import * as THREE from 'three';

// Import only positions, authored normals/UVs and triangle indices.  Baking
// attributes belong to a different geometry, created in a worker on demand.
export function makeCompactModel({positions,normals=null,uvs=null,indices=null,parts,name,polygonIds=null}){
  const count=positions.length/3,triangleCount=(indices?.length??count)/3;
  if(!count||!triangleCount||!Number.isInteger(triangleCount))throw Error('The file does not contain any triangle meshes.');
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  // Indexed files can contain unused vertices. Frame only actual faces.
  const length=indices?.length??count;
  for(let i=0;i<length;i++){
    const j=(indices?indices[i]:i)*3,x=positions[j],y=positions[j+1],z=positions[j+2];
    if(x<minX)minX=x;if(x>maxX)maxX=x;
    if(y<minY)minY=y;if(y>maxY)maxY=y;
    if(z<minZ)minZ=z;if(z>maxZ)maxZ=z;
  }
  const span=Math.max(maxX-minX,maxY-minY,maxZ-minZ);
  if(!Number.isFinite(span)||span<1e-8)throw Error('Mesh has zero or invalid size.');
  const cx=(minX+maxX)*.5,cy=(minY+maxY)*.5,cz=(minZ+maxZ)*.5,scale=2.5/span;
  for(let i=0;i<positions.length;i+=3){
    positions[i]=(positions[i]-cx)*scale;
    positions[i+1]=(positions[i+1]-cy)*scale;
    positions[i+2]=(positions[i+2]-cz)*scale;
  }
  let radius2=0;
  for(let i=0;i<length;i++){
    const j=(indices?indices[i]:i)*3,x=positions[j],y=positions[j+1],z=positions[j+2];
    const d=x*x+y*y+z*z;if(d>radius2)radius2=d;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.BufferAttribute(positions,3));
  if(normals)g.setAttribute('normal',new THREE.BufferAttribute(normals,3));
  if(uvs)g.setAttribute('uv',new THREE.BufferAttribute(uvs,2));
  if(indices)g.setIndex(new THREE.BufferAttribute(indices,1));
  g.boundingBox=new THREE.Box3(
    new THREE.Vector3((minX-cx)*scale,(minY-cy)*scale,(minZ-cz)*scale),
    new THREE.Vector3((maxX-cx)*scale,(maxY-cy)*scale,(maxZ-cz)*scale));
  g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),Math.sqrt(radius2));
  return {geometry:g,name,triangleCount,meshCount:parts.length,parts,compact:true,polygonIds,
    missingUVs:parts.some(p=>!p.hasUV),analysisReady:false,edgeStats:null,uvOverlap:null,signedCurvatureStats:null};
}

function faceNormal(p,a,b,c,out,offset){
  a*=3;b*=3;c*=3;
  const ax=p[b]-p[a],ay=p[b+1]-p[a+1],az=p[b+2]-p[a+2];
  const bx=p[c]-p[a],by=p[c+1]-p[a+1],bz=p[c+2]-p[a+2];
  const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx;
  const l=Math.hypot(x,y,z)||1;
  for(let k=0;k<3;k++){
    const j=offset+k*3;out[j]=x/l;out[j+1]=y/l;out[j+2]=z/l;
  }
}
function normalizeVector(out,o,x,y,z){
  const l=Math.hypot(x,y,z)||1;out[o]=x/l;out[o+1]=y/l;out[o+2]=z/l;
}
function directAttribute(a,itemSize){
  return a&&!a.isInterleavedBufferAttribute&&!a.normalized&&a.itemSize===itemSize?a.array:null;
}

// GLB/glTF vertex streams are already compact. Merge only the needed
// attributes with world transforms; never clone or toNonIndexed on import.
export function prepareCompactScene(root,name){
  root.updateMatrixWorld(true);
  const meshes=[];
  root.traverse(m=>{if(m.isMesh&&m.geometry?.getAttribute('position'))meshes.push(m);});
  if(!meshes.length)throw Error('The file does not contain any triangle meshes.');
  const hasNormals=meshes.some(m=>m.geometry.getAttribute('normal'));
  const hasUV=meshes.some(m=>m.geometry.getAttribute('uv'));
  let vCount=0,cCount=0,hasIndex=false;
  const entries=[];
  for(const m of meshes){
    const g=m.geometry,p=g.getAttribute('position'),n=g.getAttribute('normal');
    const count=Math.floor((g.index?.count??p.count)/3)*3;
    if(!count)continue;
    // In a mixed-normal file, keep flat-shaded missing-normal faces unique.
    const flatExpand=hasNormals&&!n;
    const vertices=flatExpand?count:p.count;
    entries.push({m,g,count,vertices,flatExpand});
    vCount+=vertices;cCount+=count;
    if(g.index&&!flatExpand)hasIndex=true;
  }
  const positions=new Float32Array(vCount*3),normals=hasNormals?new Float32Array(vCount*3):null,
    uvs=hasUV?new Float32Array(vCount*2):null;
  // For exclusively nonindexed primitives, avoid uploading a redundant index.
  // Indexed primitives with unused vertices still need their own index stream.
  const indices=hasIndex?new (vCount<=65536?Uint16Array:Uint32Array)(cCount):null;
  const parts=[];
  let vo=0,co=0;
  for(const {m,g,count,vertices,flatExpand} of entries){
    const p=g.getAttribute('position'),n=g.getAttribute('normal'),uv=g.getAttribute('uv');
    const pa=directAttribute(p,3),na=directAttribute(n,3),ua=directAttribute(uv,2);
    const mx=m.matrixWorld.elements,nm=new THREE.Matrix3().getNormalMatrix(m.matrixWorld).elements;
    const ix=g.index?.array;
    for(let i=0;i<vertices;i++){
      const src=flatExpand?(ix?ix[i]:i):i,j=(vo+i)*3,k=(vo+i)*2;
      const x=pa?pa[src*3]:p.getX(src),y=pa?pa[src*3+1]:p.getY(src),z=pa?pa[src*3+2]:p.getZ(src);
      positions[j]=mx[0]*x+mx[4]*y+mx[8]*z+mx[12];
      positions[j+1]=mx[1]*x+mx[5]*y+mx[9]*z+mx[13];
      positions[j+2]=mx[2]*x+mx[6]*y+mx[10]*z+mx[14];
      if(n){
        const x=na?na[src*3]:n.getX(src),y=na?na[src*3+1]:n.getY(src),z=na?na[src*3+2]:n.getZ(src);
        normalizeVector(normals,j,nm[0]*x+nm[3]*y+nm[6]*z,nm[1]*x+nm[4]*y+nm[7]*z,nm[2]*x+nm[5]*y+nm[8]*z);
      }
      if(uv){uvs[k]=ua?ua[src*2]:uv.getX(src);uvs[k+1]=ua?ua[src*2+1]:uv.getY(src);}
    }
    if(flatExpand)for(let i=0;i<count;i+=3)faceNormal(positions,vo+i,vo+i+1,vo+i+2,normals,(vo+i)*3);
    if(indices)for(let i=0;i<count;i++)indices[co+i]=vo+(flatExpand||!ix?i:ix[i]);
    const meshId=parts.length,first=co/3;
    const groups=g.groups.map(group=>({start:first+Math.floor(group.start/3),
      count:Math.min(count/3-Math.floor(group.start/3),Math.floor(group.count/3)),materialId:meshId*16+(group.materialIndex||0)}))
      .filter(group=>group.count>0).sort((a,b)=>a.start-b.start);
    parts.push({start:first,count:count/3,meshId,hasUV:!!uv,groups});
    vo+=vertices;co+=count;
  }
  return makeCompactModel({positions,normals,uvs,indices,parts,name});
}

// Expand only at Bake (not Import); all triangle IDs, fallback UVs and UV
// centroids match the old baker. No decimation or change of triangle order.
export function expandForBake(model){
  if(!model.compact)return model.geometry;
  const src=model.geometry,p=src.getAttribute('position').array,n=src.getAttribute('normal')?.array,
    uv=src.getAttribute('uv')?.array,index=src.index?.array,count=model.triangleCount*3;
  const positions=new Float32Array(count*3),normals=new Float32Array(count*3),
    uvs=new Float32Array(count*2),centroids=new Float32Array(count*2),
    ids=new Float32Array(count),meshIds=new Float32Array(count),triangleIds=new Float32Array(count);
  for(const part of model.parts){
    const cols=Math.ceil(Math.sqrt(part.count)),groups=part.groups||[];
    let gi=0;
    for(let t=part.start;t<part.start+part.count;t++){
      while(gi<groups.length&&t>=groups[gi].start+groups[gi].count)gi++;
      const group=groups[gi],id=group&&t>=group.start?group.materialId:part.meshId*16;
      const a=t*3,local=t-part.start;
      const tx=(local%cols)/cols,ty=Math.floor(local/cols)/cols;
      let u=0,v=0;
      for(let k=0;k<3;k++){
        const j=a+k,i=index?index[j]:j,so=i*3,doff=j*3,suv=i*2,duv=j*2;
        positions[doff]=p[so];positions[doff+1]=p[so+1];positions[doff+2]=p[so+2];
        if(n){normals[doff]=n[so];normals[doff+1]=n[so+1];normals[doff+2]=n[so+2];}
        const x=part.hasUV&&uv?uv[suv]:tx+(k===1?.92:.08)/cols;
        const y=part.hasUV&&uv?uv[suv+1]:ty+(k===2?.92:.08)/cols;
        uvs[duv]=x;uvs[duv+1]=y;u+=uvs[duv];v+=uvs[duv+1];
        ids[j]=id;meshIds[j]=part.meshId;triangleIds[j]=t;
      }
      if(!n)faceNormal(positions,a,a+1,a+2,normals,a*3);
      for(let k=0;k<3;k++){const o=(a+k)*2;centroids[o]=u/3;centroids[o+1]=v/3;}
    }
  }
  const g=new THREE.BufferGeometry();
  for(const [name,array,size] of [
    ['position',positions,3],['normal',normals,3],['uv',uvs,2],
    ['aUvCentroid',centroids,2],['aId',ids,1],['aMeshId',meshIds,1],['aTriangleId',triangleIds,1]
  ])g.setAttribute(name,new THREE.BufferAttribute(array,size));
  g.boundingBox=src.boundingBox.clone();g.boundingSphere=src.boundingSphere.clone();
  return g;
}
