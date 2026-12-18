import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {gzipSync,strToU8} from 'fflate';
import {createDemoMesh,prepareBakeGeometry,buildBVH} from '../src/geometry.js';
import {buildEdgeNeighborhood} from '../src/edge.js';
import {buildRunoffAtlas} from '../src/runoff.js';
import {buildUVSeamAtlas} from '../src/seams.js';
import {BAKE_TASKS,ANALYSIS_ATTRIBUTES,packGeometry,packModel,unpackModel,
  attachAttributes,unpackGeometry,unpackAtlas,workerLimit,transferBuffers,executeMeshJob} from '../src/mesh-jobs.js';

// Exercise the exact browser worker entry/protocol in Node worker threads; this
// checks that transferred results remain valid and do not detach live meshes.
function workerJob(task,payload){
  const moduleUrl=new URL('../src/mesh-worker.js',import.meta.url).href;
  const worker=new Worker(`
    const {parentPort}=require('node:worker_threads');
    globalThis.self={postMessage:(data,transfer)=>parentPort.postMessage(data,transfer)};
    import(${JSON.stringify(moduleUrl)}).then(()=>parentPort.on('message',data=>self.onmessage({data})));
  `,{eval:true});
  return new Promise((resolve,reject)=>{
    worker.on('error',reject);
    worker.on('message',data=>{
      if(data.type==='error')reject(Error(data.message));
      if(data.type==='result')resolve(data.result);
    });
    worker.postMessage({task,payload},transferBuffers(payload));
  }).finally(()=>worker.terminate());
}
test('mesh worker roundtrip retains geometry, bounds, triangle IDs and all UVs',async()=>{
  const text='o tri\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nf 1/1 2/2 3/3\n';
  const file=new File([text],'tri.obj');
  const stages=[];
  const data=await executeMeshJob('import',{file},message=>stages.push(message));
  const result=unpackModel(structuredClone(data,{transfer:transferBuffers(data)}));
  assert.equal(result.triangleCount,1);
  assert.equal(result.missingUVs,false);
  assert.equal(result.analysisReady,false);
  assert.ok(result.geometry.boundingSphere.radius>0);
  assert.equal(result.geometry.getAttribute('aTriangleId'),undefined);
  assert.equal(result.compact,true);
  assert.ok(result.geometry.index);
  assert.ok(stages.length>=2);
  const expanded=unpackGeometry(await executeMeshJob('expand',{model:packModel(result)}));
  assert.deepEqual([...expanded.getAttribute('aTriangleId').array],[0,0,0]);
  assert.equal(expanded.index,null);
});
test('parallel CPU bake tasks produce the same atlas and curvature bytes as serial baking',async()=>{
  const model=createDemoMesh({deferAnalysis:true});
  const reference=createDemoMesh({deferAnalysis:true});
  const data=await Promise.all(BAKE_TASKS.map(async task=>{
    const geometry=packGeometry(model.geometry,task.attributes,true);
    const result=await workerJob(task.id,{geometry,missingUVs:model.missingUVs});
    assert.equal(geometry.attributes.position.array.byteLength,0,'worker owns copied input buffer');
    return [task.id,result];
  }));
  assert.ok(model.geometry.getAttribute('position').array.byteLength>0,'live viewport buffer stays intact');
  const results=Object.fromEntries(data);
  prepareBakeGeometry(reference);
  attachAttributes(model.geometry,results.analysis.attributes);
  for(const name of ANALYSIS_ATTRIBUTES){
    assert.deepEqual(model.geometry.getAttribute(name).array,reference.geometry.getAttribute(name).array,name);
  }
  assert.deepEqual(results.analysis.edgeStats,reference.edgeStats);
  assert.equal(results.analysis.uvOverlap,reference.uvOverlap);
  for(const [key,build] of [['features',buildEdgeNeighborhood],['runoff',buildRunoffAtlas],['uvSeams',buildUVSeamAtlas]]){
    const original=build(reference.geometry),restored=unpackAtlas(results[key]);
    assert.deepEqual(restored.texture.image.data,original.texture.image.data,key);
    original.dispose();restored.dispose();
  }
  const bvh=buildBVH(reference.geometry);
  assert.deepEqual(results.bvh.nodes.data,bvh.nodes.texture.image.data);
  assert.deepEqual(results.bvh.triangles.data,bvh.triangles.texture.image.data);
  bvh.dispose();
});
test('worker concurrency reserves a CPU core and throttles large atlases',()=>{
  assert.equal(workerLimit(12,1,16),1);
  assert.equal(workerLimit(12,2,16),1);
  assert.equal(workerLimit(12,12,16),3);
  assert.equal(workerLimit(100000,12,16),2);
  assert.equal(workerLimit(200000,12,16),1);
  assert.equal(workerLimit(12,12,4),1);
});
test('opening compressed projects moves decode and geometry preparation off the UI path',async()=>{
  const model=createDemoMesh({deferAnalysis:true}),g=model.geometry;
  const data={format:'peent3d',version:1,name:'Test project',layers:[{name:'Material'}],
    mesh:Object.fromEntries(['position','normal','uv'].map(name=>[name,Array.from(g.getAttribute(name).array)]))};
  const file=new File([gzipSync(strToU8(JSON.stringify(data)))],'test.peent');
  const result=await executeMeshJob('project',{file});
  assert.equal(result.project.mesh,undefined);
  assert.deepEqual(result.project.layers,data.layers);
  assert.equal(unpackModel(result.model).triangleCount,12);
  await assert.rejects(executeMeshJob('import',{file}),/Supported mesh formats/);
});

test('embedded glTF geometry buffers decode without fetching data URIs or loading images',async()=>{
  const data=new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1]);
  const bytes=Buffer.from(data.buffer);
  const gltf={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2},material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],
    textures:[{source:0}],images:[{uri:'data:image/png;base64,unused'}],
    buffers:[{byteLength:bytes.length,uri:'data:application/octet-stream;base64,'+bytes.toString('base64')}],
    bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:36},{buffer:0,byteOffset:72,byteLength:24}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]},
      {bufferView:1,componentType:5126,count:3,type:'VEC3'},{bufferView:2,componentType:5126,count:3,type:'VEC2'}]};
  const model=unpackModel(await executeMeshJob('import',{file:new File([JSON.stringify(gltf)],'test.gltf')}));
  assert.equal(model.triangleCount,1);
  assert.equal(model.missingUVs,false);
  // Standard GLB's embedded binary chunk still goes through GLTFLoader.
  delete gltf.buffers[0].uri;
  const text=Buffer.from(JSON.stringify(gltf));
  const pad=Buffer.alloc((4-text.length%4)%4,0x20),json=Buffer.concat([text,pad]);
  const header=Buffer.alloc(20),binHeader=Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);
  header.writeUInt32LE(28+json.length+bytes.length,8);
  header.writeUInt32LE(json.length,12);header.writeUInt32LE(0x4e4f534a,16);
  binHeader.writeUInt32LE(bytes.length,0);binHeader.writeUInt32LE(0x004e4942,4);
  const glb=unpackModel(await executeMeshJob('import',{file:new File([header,json,binHeader,bytes],'test.glb')}));
  assert.equal(glb.triangleCount,1);
  assert.deepEqual(glb.geometry.getAttribute('position').array,model.geometry.getAttribute('position').array);
});
