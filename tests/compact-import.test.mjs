import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js';
import {parseCompactOBJ} from '../src/obj-import.js';
import {prepareCompactScene,expandForBake} from '../src/compact-geometry.js';
import {prepareScene} from '../src/geometry.js';
import {executeMeshJob,packGeometry,packModel,unpackModel,unpackGeometry,transferBuffers} from '../src/mesh-jobs.js';
import {gzipSync,strToU8} from 'fflate';

function close(a,b,tolerance=1e-6){
  assert.equal(a.length,b.length);
  for(let i=0;i<a.length;i++)assert.ok(Math.abs(a[i]-b[i])<=tolerance,`mismatch at ${i}: ${a[i]} vs ${b[i]}`);
}
function compareExpanded(actual,expected){
  for(const name of ['position','normal','uv','aUvCentroid','aId','aMeshId','aTriangleId']){
    close(actual.getAttribute(name).array,expected.getAttribute(name).array);
  }
  assert.equal(actual.index,null);
}
test('compact OBJ keeps independent normal and UV indices, relative faces, material groups and winding',()=>{
  const text=[
    'o panel','v 0 0 0','v 1 0 0','v 1 1 0','v 0 1 0',
    'vt 0 0','vt 1 0','vt 1 1','vt 0 1','vt .25 .25','vn 0 0 1','vn 0 0 -1',
    'usemtl A','f 1/1/1 2/2/1 3/3/1 4/4/1','usemtl B','f -4/5/2 -1/4/2 -2/3/2',
    'g second','v 0 0 1','v 1 0 1','v 0 1 1','f 5/1/1 6/2/1 7/4/1'
  ].join('\n');
  const model=parseCompactOBJ(text,'test.obj');
  assert.equal(model.meshCount,2);assert.equal(model.triangleCount,4);
  assert.equal(model.geometry.getAttribute('aId'),undefined);
  assert.ok(model.geometry.getAttribute('position').count<12);
  const old=prepareScene(new OBJLoader().parse(text),'test.obj',{deferAnalysis:true});
  compareExpanded(expandForBake(model),old.geometry);
});
test('unwrapped sculpt uses a shared index and defers flat normals and fallback UVs until baking',()=>{
  const text='o sculpt\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n';
  const compact=parseCompactOBJ(text,'sculpt.obj');
  assert.equal(compact.geometry.getAttribute('position').count,4);
  assert.deepEqual([...compact.geometry.index.array],[0,1,2,0,2,3]);
  assert.equal(compact.geometry.getAttribute('normal'),undefined);
  assert.equal(compact.geometry.getAttribute('uv'),undefined);
  assert.equal(compact.missingUVs,true);
  compareExpanded(expandForBake(compact),prepareScene(new OBJLoader().parse(text),'sculpt.obj',{deferAnalysis:true}).geometry);
});
test('GLB scene preparation keeps shared vertices, transform, split IDs and UV coordinates',()=>{
  const group=new THREE.Group();
  for(let i=0;i<2;i++){
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,3),new THREE.MeshStandardMaterial());
    mesh.rotation.set(.3,.5,.7);mesh.scale.set(1,2,.75);mesh.position.x=i*2;
    group.add(mesh);
  }
  const compact=prepareCompactScene(group,'boxes');
  assert.equal(compact.triangleCount,24);
  assert.equal(compact.geometry.getAttribute('position').count,48);
  assert.equal(compact.geometry.index.count,72);
  compareExpanded(expandForBake(compact),prepareScene(group,'boxes',{deferAnalysis:true}).geometry);
});
test('large indexed OBJ retains every face but avoids per-triangle baking allocations',()=>{
  const n=200,lines=[];
  for(let y=0;y<=n;y++)for(let x=0;x<=n;x++)lines.push('v '+x+' 0 '+y);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const a=y*(n+1)+x+1,b=a+n+1;lines.push('f '+a+' '+b+' '+(b+1)+' '+(a+1));
  }
  const result=parseCompactOBJ(lines.join('\n'),'grid.obj');
  assert.equal(result.triangleCount,80000);
  assert.equal(result.geometry.getAttribute('position').count,40401);
  assert.deepEqual(Object.keys(result.geometry.attributes),['position']);
  const bytes=result.geometry.getAttribute('position').array.byteLength+result.geometry.index.array.byteLength;
  assert.ok(bytes<1_000_000,'Dense file should keep only the actual indexed source geometry');
  const payload=packModel(result),cloned=structuredClone(payload,{transfer:transferBuffers(payload)});
  const copy=unpackModel(cloned);
  assert.equal(copy.geometry.index.count,240000);
  assert.equal(copy.geometry.index.array.constructor,Uint16Array);
});
test('expansion worker can transfer its nonindexed output without detaching the preview',async()=>{
  const result=parseCompactOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3','tri.obj');
  const source={...result,geometry:packGeometry(result.geometry,undefined,true)};
  const expanded=unpackGeometry(await executeMeshJob('expand',{model:source}));
  assert.equal(expanded.index,null);
  assert.equal(expanded.getAttribute('aTriangleId').count,3);
  assert.ok(result.geometry.index.array.byteLength>0);
});
test('version 2 compact project retains topology, material groups, missing UV state and unbaked flag',async()=>{
  const source=parseCompactOBJ('o A\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3','test.obj');
  const data={format:'peent3d',version:2,name:source.name,baked:false,layers:[],
    mesh:{position:Array.from(source.geometry.getAttribute('position').array),
      index:Array.from(source.geometry.index.array),normal:null,uv:null,parts:source.parts}};
  const file=new File([gzipSync(strToU8(JSON.stringify(data)))],'test.peent');
  const loaded=await executeMeshJob('project',{file});
  const result=unpackModel(loaded.model);
  assert.equal(loaded.project.baked,false);
  assert.equal(result.missingUVs,true);
  assert.deepEqual(result.parts,source.parts);
  compareExpanded(expandForBake(result),expandForBake(source));
});
test('malformed indices fail before allocating/painting invalid geometry',()=>{
  assert.throws(()=>parseCompactOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 4','invalid.obj'),/out of range/);
});
