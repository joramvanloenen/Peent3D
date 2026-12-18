import createXAtlas from 'xatlas-wasm';

// The worker receives only copied, transferable geometry buffers. xatlas
// generates chart seams, so vertex count can increase, but triangle order,
// positions, normals, mesh and material IDs must be preserved exactly.
function legacyParts(model){
  const attributes=model.geometry.attributes;
  const mesh=attributes.aMeshId?.array,id=attributes.aId?.array;
  const parts=[];
  let part,group;
  for(let t=0;t<model.triangleCount;t++){
    const meshId=mesh?.[t*3]??0,materialId=id?.[t*3]??meshId*16;
    if(!part||part.meshId!==meshId){
      part={start:t,count:0,meshId,groups:[],hasUV:!model.missingUVs};
      parts.push(part);group=null;
    }
    if(!group||group.materialId!==materialId){
      group={start:t,count:0,materialId};part.groups.push(group);
    }
    part.count++;group.count++;
  }
  return parts;
}
function chartMaterials(parts,triangleCount){
  // Different object or material ranges must not be joined into a chart,
  // even when separate meshes have coincident geometry or identical IDs.
  const data=new Uint32Array(triangleCount);
  let next=0;
  for(const part of parts){
    data.fill(next++,part.start,part.start+part.count);
    for(const g of part.groups||[])data.fill(next++,g.start,g.start+g.count);
  }
  return data;
}
const stages=['Preparing connected mesh','Finding and flattening UV islands','Packing UV islands','Building UV vertices'];
const weights=[.05,.15,.65,.90,.96];

export async function unwrapPackedModel(model,{resolution=2048,padding=4}={},onProgress=()=>{}){
  const source=model.geometry,attrs=source.attributes,positions=attrs.position.array,
    normals=attrs.normal?.array,indices=source.index?.array,
    parts=model.compact?model.parts:legacyParts(model),corners=model.triangleCount*3;
  resolution=Math.max(256,Math.min(4096,Math.round(Number(resolution)||2048)));
  padding=Math.max(1,Math.min(16,Math.round(Number(padding)||4)));
  if(!parts?.length||!corners||corners!==(indices?.length??positions.length/3))
    throw Error('Invalid mesh geometry for UV unwrapping.');
  onProgress('Loading offline xatlas unwrapper…',.01);
  const xatlas=await createXAtlas(),atlas=xatlas.createAtlas();
  try{
    let lastCategory=-1,lastProgress=-1;
    atlas.setProgressCallback((category,progress)=>{
      if(category!==lastCategory||progress!==lastProgress){
        lastCategory=category;lastProgress=progress;
        const message=stages[category]||'Generating UVs';
        const start=weights[category]??.05,end=weights[category+1]??.96;
        onProgress(message+' · '+progress+'%',start+(end-start)*progress/100);
      }
      return true;
    });
    const error=atlas.addMesh({
      positions, ...(normals?{normals}:{}),
      ...(indices?{indices:indices instanceof Uint16Array||indices instanceof Uint32Array?indices:new Uint32Array(indices)}:{}),
      faceMaterialData:chartMaterials(parts,model.triangleCount)
    });
    if(error!==0)throw Error('UV unwrap: '+xatlas.addMeshErrorString(error));
    atlas.generate({useInputMeshUvs:false,fixWinding:false,maxIterations:1},{
      resolution,padding,bilinear:true,texelsPerUnit:0,rotateCharts:true,rotateChartsToAxis:true
    });
    if(atlas.atlasCount!==1||!atlas.width||!atlas.height||!atlas.chartCount)
      throw Error('Could not generate a single usable UV atlas. Try another mesh or smaller padding.');
    onProgress('Transferring UV seams and preserving original geometry…',.97);
    // xatlas UVs are pixel coordinates in a possibly rectangular atlas.
    // Normalize both axes against the SAME size to keep texel density isotropic.
    const side=Math.max(atlas.width,atlas.height),
      offsetX=(side-atlas.width)*.5,offsetY=(side-atlas.height)*.5,
      output=atlas.getMesh(0);
    if(output.indices.length!==corners)throw Error('UV unwrap changed the triangle count; original mesh retained.');
    const pos=new Float32Array(output.vertexCount*3),
      normal=normals?new Float32Array(output.vertexCount*3):null,
      uv=new Float32Array(output.vertexCount*2),
      chart=new Float32Array(output.vertexCount),
      xrefs=new Uint32Array(output.vertexCount);
    let invalidVertices=0;
    for(let i=0;i<output.vertexCount;i++){
      const v=output.vertices[i],src=v.xref;
      if(!Number.isInteger(src)||src<0||src>=positions.length/3)
        throw Error('Invalid output geometry from UV unwrapper.');
      xrefs[i]=src;
      for(let k=0;k<3;k++){
        pos[i*3+k]=positions[src*3+k];
        if(normal)normal[i*3+k]=normals[src*3+k];
      }
      if(v.atlasIndex===-1){
        // Degenerate faces have no surface area to unwrap, but are retained.
        invalidVertices++;chart[i]=0;continue;
      }
      if(v.atlasIndex!==0||!v.uv.every(Number.isFinite))throw Error('Invalid UV atlas output.');
      const u=(v.uv[0]+offsetX)/side,w=(v.uv[1]+offsetY)/side;
      if(u<-.00001||w<-.00001||u>1.00001||w>1.00001)throw Error('UV atlas exceeds the 0–1 texture tile.');
      uv[i*2]=Math.max(0,Math.min(1,u));uv[i*2+1]=Math.max(0,Math.min(1,w));
      chart[i]=v.chartIndex+1;
    }
    const index=new (output.vertexCount<=65536?Uint16Array:Uint32Array)(corners);
    for(let c=0;c<corners;c++){
      const i=output.indices[c];
      if(i>=output.vertexCount||xrefs[i]!== (indices?indices[c]:c))
        throw Error('UV unwrap changed triangle order or winding; original mesh retained.');
      index[c]=i;
    }
    const attributes={
      position:{array:pos,itemSize:3},uv:{array:uv,itemSize:2},
      aUVChart:{array:chart,itemSize:1}
    };
    if(normal)attributes.normal={array:normal,itemSize:3};
    const uvUnwrap={
      chartCount:atlas.chartCount,utilization:atlas.getUtilization(0)*(atlas.width*atlas.height)/(side*side),
      resolution,padding,invalidVertices
    };
    return {...model,compact:true,missingUVs:false,analysisReady:false,edgeStats:null,
      uvOverlap:null,signedCurvatureStats:null,uvUnwrap,
      parts:parts.map(p=>({...p,hasUV:true})),
      geometry:{attributes,index:{array:index,itemSize:1},box:source.box,sphere:source.sphere}
    };
  }finally{atlas.destroy();}
}
