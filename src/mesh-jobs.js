import {bombard} from './bombard.js';
// Plain transferable payloads: never send THREE objects or WebGL resources
// between workers and the renderer. The GL context stays with PeentGPU.
import * as THREE from 'three';
import {gunzipSync,strFromU8} from 'fflate';
import {loadMesh,prepareScene,prepareBakeGeometry,buildBVH} from './geometry.js';
import {expandForBake,makeCompactModel} from './compact-geometry.js';
import {buildEdgeNeighborhood} from './edge.js';
import {buildRunoffAtlas} from './runoff.js';
import {buildUVSeamAtlas} from './seams.js';
import {buildFillTopology} from './fill-topology.js';
import {isProjectArchive,decodeProjectArchive,encodeProjectArchive,validateProjectSnapshot} from './project-archive.js';

export function packAttributes(geometry,names=Object.keys(geometry.attributes),copy=false){
  return Object.fromEntries(names.map(name=>{
    const a=geometry.getAttribute(name);
    if(!a)return null;
    return [name,{array:copy?a.array.slice():a.array,itemSize:a.itemSize,normalized:a.normalized}];
  }).filter(Boolean));
}
export function attachAttributes(geometry,attributes){
  for(const [name,a] of Object.entries(attributes))
    geometry.setAttribute(name,new THREE.BufferAttribute(a.array,a.itemSize,a.normalized));
}
export function packGeometry(geometry,names,copy=false){
  return {
    attributes:packAttributes(geometry,names,copy),
    index:geometry.index?{array:copy?geometry.index.array.slice():geometry.index.array,itemSize:1}:null,
    box:geometry.boundingBox?[geometry.boundingBox.min.toArray(),geometry.boundingBox.max.toArray()]:null,
    sphere:geometry.boundingSphere?[geometry.boundingSphere.center.toArray(),geometry.boundingSphere.radius]:null
  };
}
export function unpackGeometry(data){
  const g=new THREE.BufferGeometry();
  attachAttributes(g,data.attributes);
  if(data.index)g.setIndex(new THREE.BufferAttribute(data.index.array,1));
  if(data.box)g.boundingBox=new THREE.Box3(new THREE.Vector3(...data.box[0]),new THREE.Vector3(...data.box[1]));
  if(data.sphere)g.boundingSphere=new THREE.Sphere(new THREE.Vector3(...data.sphere[0]),data.sphere[1]);
  return g;
}
export function packModel(model){
  return {...model,geometry:packGeometry(model.geometry)};
}
export function unpackModel(data){
  return {...data,geometry:unpackGeometry(data.geometry)};
}
function packAtlas(atlas,metadata={}){
  const {texture,width,height}=atlas;
  return {data:texture.image.data,width,height,...metadata};
}
export function unpackAtlas(atlas){
  const {data,width,height,...meta}=atlas;
  const texture=new THREE.DataTexture(data,width,height,THREE.RGBAFormat,THREE.FloatType);
  texture.minFilter=THREE.NearestFilter;texture.magFilter=THREE.NearestFilter;
  texture.generateMipmaps=false;texture.needsUpdate=true;
  return {texture,width,height,...meta,dispose(){texture.dispose();}};
}
// Transfer the underlying buffers, not JS objects containing millions of
// individual numbers. A Set also handles attributes sharing one buffer.
export function transferBuffers(value){
  const buffers=new Set();
  function visit(v){
    if(!v||typeof v!=='object')return;
    if(ArrayBuffer.isView(v)){if(v.buffer instanceof ArrayBuffer)buffers.add(v.buffer);return;}
    if(v instanceof ArrayBuffer){buffers.add(v);return;}
    if(typeof Blob!=='undefined'&&v instanceof Blob)return;
    for(const child of Object.values(v))visit(child);
  }
  visit(value);return [...buffers];
}
export const ANALYSIS_ATTRIBUTES=['aCurvature','aSignedMeanCurvature','aGeometricNormal','aEdgeAngles','aEdgeAltitude','aBarycentric'];
export const BAKE_TASKS=[
  {id:'analysis',label:'Curvature & topology',attributes:['position','uv','aMeshId']},
  {id:'features',label:'Feature edges',attributes:['position','aMeshId']},
  {id:'runoff',label:'Gravity-flow atlas',attributes:['position','aMeshId']},
  {id:'uvSeams',label:'UV seams',attributes:['position','uv','aMeshId']},
  {id:'bvh',label:'Ray-tracing BVH',attributes:['position']}
];
// The atlas builders allocate substantial per-triangle buffers. Limit parallel
// jobs on large meshes/low-memory devices rather than oversubscribing RAM.
export function workerLimit(triangleCount,cores=4,memory=8){
  const available=Math.max(1,Math.min(4,(cores||4)-1));
  const memoryLimit=triangleCount>150000||memory<=4?1:triangleCount>50000?2:3;
  return Math.min(available,memoryLimit);
}
export async function executeMeshJob(task,payload,onProgress=()=>{}){
  if(task==='import'){
    return packModel(await loadMesh(payload.file,onProgress));
  }
  if(task==='expand'){
    onProgress('Expanding bake-only geometry…');
    return packGeometry(expandForBake(unpackModel(payload.model)));
  }
  if(task==='saveProject'){
    onProgress('Compressing complete project snapshot…');
    return encodeProjectArchive(payload.project);
  }
  if(task==='project'){
    onProgress('Decoding project data…');
    const bytes=new Uint8Array(await payload.file.arrayBuffer());
    if(isProjectArchive(bytes)){
      onProgress('Restoring saved geometry and baked map buffers…');
      const data=validateProjectSnapshot(decodeProjectArchive(bytes));
      const {model,...project}=data;
      return {model,project};
    }
    let data;
    try{data=JSON.parse(strFromU8(gunzipSync(bytes)));}
    catch{data=JSON.parse(strFromU8(bytes));}
    if(data.format!=='peent3d'||![1,2].includes(data.version))throw Error('Unsupported Peent3D project version');
    onProgress('Preparing project mesh…');
    let model;
    if(data.version===2){
      const mesh=data.mesh||{},read=(name,size,required)=> {
        const a=mesh[name];
        if(a==null&&!required)return null;
        if(!Array.isArray(a)||a.length%size||a.length>30_000_000)throw Error('Invalid '+name+' mesh data');
        return new Float32Array(a);
      };
      const positions=read('position',3,true),normals=read('normal',3,false),uvs=read('uv',2,false);
      const vertices=positions.length/3;
      if(normals&&normals.length!==positions.length||uvs&&uvs.length!==vertices*2)throw Error('Mismatched compact mesh attributes');
      let indices=null;
      if(mesh.index!=null){
        if(!Array.isArray(mesh.index)||mesh.index.length%3||mesh.index.length>30_000_000)throw Error('Invalid mesh index buffer');
        indices=new (vertices<=65536?Uint16Array:Uint32Array)(mesh.index.length);
        for(let i=0;i<indices.length;i++){
          const v=mesh.index[i];
          if(!Number.isInteger(v)||v<0||v>=vertices)throw Error('Mesh index is out of range');
          indices[i]=v;
        }
      }
      const triangles=(indices?.length??vertices)/3;
      if(!Array.isArray(mesh.parts)||!mesh.parts.length)throw Error('Missing mesh groups');
      let start=0;
      for(const part of mesh.parts){
        if(part.start!==start||!Number.isInteger(part.count)||part.count<=0||
          !Number.isInteger(part.meshId)||part.meshId<0||typeof part.hasUV!=='boolean'||!Array.isArray(part.groups))
          throw Error('Invalid mesh group');
        if(part.hasUV&&!uvs)throw Error('Missing authored UVs');
        let previous=part.start;
        for(const group of part.groups){
          if(!Number.isInteger(group.start)||!Number.isInteger(group.count)||group.start<previous||
            group.count<=0||group.start+group.count>part.start+part.count||!Number.isFinite(group.materialId))
            throw Error('Invalid material group');
          previous=group.start+group.count;
        }
        start+=part.count;
      }
      if(start!==triangles)throw Error('Incomplete mesh groups');
      let polygonIds=null;
      if(mesh.polygonIds!=null){
        if(!Array.isArray(mesh.polygonIds)||mesh.polygonIds.length!==triangles||mesh.polygonIds.some(v=>!Number.isInteger(v)||v<0||v>=triangles))throw Error('Invalid polygon IDs');
        polygonIds=new Uint32Array(mesh.polygonIds);
      }
      model=makeCompactModel({positions,normals,uvs,indices,parts:mesh.parts,name:data.name,polygonIds});
    }else{
      const g=new THREE.BufferGeometry();
      for(const key of ['position','normal','uv']){
        const array=data.mesh?.[key];
        if(!Array.isArray(array)||array.length>30_000_000)throw Error('Invalid '+key+' mesh data');
        g.setAttribute(key,new THREE.Float32BufferAttribute(array,key==='uv'?2:3));
      }
      model=prepareScene(new THREE.Mesh(g,new THREE.MeshStandardMaterial()),data.name,{deferAnalysis:true});
    }
    delete data.mesh;
    return {model:packModel(model),project:data};
  }
  const geometry=unpackGeometry(payload.geometry);
  switch(task){
    case 'bombard': return bombard(geometry,payload.options);
    case 'fillTopology': return buildFillTopology(geometry,onProgress);
    case 'analysis': {
      const result=prepareBakeGeometry({geometry,missingUVs:payload.missingUVs,analysisReady:false});
      return {attributes:packAttributes(geometry,ANALYSIS_ATTRIBUTES),
        edgeStats:result.edgeStats,uvOverlap:result.uvOverlap,
        signedCurvatureStats:result.signedCurvatureStats};
    }
    case 'features': {
      const atlas=buildEdgeNeighborhood(geometry,{maxTextureSize:payload.maxTextureSize});
      return packAtlas(atlas,{segmentStart:atlas.segmentStart,overflow:atlas.overflow,maxFound:atlas.maxFound});
    }
    case 'runoff': {
      const atlas=buildRunoffAtlas(geometry,{maxTextureSize:payload.maxTextureSize});
      return packAtlas(atlas,{stats:atlas.stats});
    }
    case 'uvSeams': {
      const atlas=buildUVSeamAtlas(geometry,{flowLinks:payload.flowLinks,maxTextureSize:payload.maxTextureSize});
      return packAtlas(atlas,{stats:atlas.stats});
    }
    case 'bvh': {
      const bvh=buildBVH(geometry,{maxTextureSize:payload.maxTextureSize});
      return {nodes:packAtlas(bvh.nodes),triangles:packAtlas(bvh.triangles),
        nodeCount:bvh.nodeCount,triangleCount:bvh.triangleCount};
    }
    default:throw Error('Unknown mesh worker task: '+task);
  }
}
