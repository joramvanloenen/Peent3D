import {test} from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync,strFromU8} from 'fflate';
import {encodeProjectArchive,decodeProjectArchive,validateProjectSnapshot,isProjectArchive} from '../src/project-archive.js';
import {executeMeshJob,packGeometry,unpackModel} from '../src/mesh-jobs.js';
import {createDemoMesh} from '../src/geometry.js';
import {parseCompactOBJ} from '../src/obj-import.js';
const snapshot=model=>({format:'peent3d',version:3,name:model.name,resolution:256,samples:8,distance:.35,layers:[],
 model:{...model,geometry:packGeometry(model.geometry,undefined,true)},baked:false,cache:null});
test('Version 3 preserves typed array bytes, shared images, and arbitrary signed data',()=>{
 const data='data:image/png;base64,AAAA';
 const arrays={half:new Uint16Array([0xBC00,0x3C00,0x7BFF,0x0400,0x4CFF]),atlas:new Float32Array([-2.5,65536,1/3,0]),bytes:new Uint8Array([0,254,255])};
 const source={...snapshot(createDemoMesh({deferAnalysis:true})),layers:[{textureMaps:{roughness:{data},metalness:{data}}}],arrays};
 const zip=encodeProjectArchive(source);assert.ok(isProjectArchive(zip));
 const files=unzipSync(zip),manifest=JSON.parse(strFromU8(files['project.json']));
 assert.equal(manifest.layers[0].textureMaps.roughness.data.$image,manifest.layers[0].textureMaps.metalness.data.$image);
 const decoded=decodeProjectArchive(zip);
 assert.deepEqual(decoded.arrays,arrays);assert.equal(decoded.layers[0].textureMaps.roughness.data,data);
 assert.deepEqual(decoded.model.geometry.attributes.uv.array,source.model.geometry.attributes.uv.array);
});
test('New unbaked indexed project loads its exact UVs and positions without normalizing or generating again',async()=>{
 const model=parseCompactOBJ('v 0 0 0\nv 2 0 0\nv 0 1 0\nvt .123 .321\nvt .9 .2\nvt .2 .99\nf 1/1 2/2 3/3','Exact UVs');
 const source=snapshot(model);const zip=encodeProjectArchive(source);
 const loaded=await executeMeshJob('project',{file:new Blob([zip])});
 const restored=unpackModel(loaded.model);
 assert.deepEqual(restored.geometry.getAttribute('uv').array,model.geometry.getAttribute('uv').array);
 assert.deepEqual(restored.geometry.getAttribute('position').array,model.geometry.getAttribute('position').array);
 assert.deepEqual(restored.geometry.index?.array,model.geometry.index?.array);
 assert.equal(loaded.project.baked,false);
 assert.equal(loaded.project.cache,null);
});
test('Incomplete baked snapshot rejected instead of silently rebaking',()=>{
 const save=snapshot(createDemoMesh({deferAnalysis:true}));save.baked=true;
 assert.throws(()=>validateProjectSnapshot(save),/Saved mesh maps are missing/);
 save.cache={maps:{},bakeGeometry:null};
 assert.throws(()=>validateProjectSnapshot(save),/Cached position map is missing/);
});
