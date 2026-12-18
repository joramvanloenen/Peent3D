import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {prepareCompactScene,expandForBake} from '../src/compact-geometry.js';
import {createDemoMesh,estimateUVOverlap} from '../src/geometry.js';
import {packModel,unpackModel,executeMeshJob} from '../src/mesh-jobs.js';
import {unwrapPackedModel} from '../src/uv-unwrap.js';

const unwrap=async model=>unpackModel(await unwrapPackedModel(packModel(model),{resolution:1024,padding:4}));
function verifyGeometry(before,after){
  assert.equal(after.triangleCount,before.triangleCount);
  assert.equal(after.meshCount,before.meshCount);
  assert.equal(after.compact,true);
  assert.equal(after.missingUVs,false);
  assert.equal(after.analysisReady,false);
  const a=before.geometry,b=after.geometry;
  const inPos=a.getAttribute('position').array,outPos=b.getAttribute('position').array;
  const inNorm=a.getAttribute('normal')?.array,outNorm=b.getAttribute('normal')?.array;
  const ix=a.index?.array,ox=b.index.array;
  for(let i=0;i<ox.length;i++){
    const src=(ix?ix[i]:i)*3,dst=ox[i]*3;
    for(let k=0;k<3;k++){
      assert.equal(outPos[dst+k],inPos[src+k]);
      if(inNorm)assert.equal(outNorm[dst+k],inNorm[src+k]);
    }
  }
  for(const v of b.getAttribute('uv').array)assert.ok(Number.isFinite(v)&&v>=0&&v<=1);
  assert.ok(after.parts.every(p=>p.hasUV));
  const expanded=expandForBake(after);
  assert.equal(expanded.getAttribute('position').count,before.triangleCount*3);
  assert.equal(expanded.getAttribute('aTriangleId').getX(before.triangleCount*3-1),before.triangleCount-1);
  return expanded;
}
test('legacy nonindexed cube receives six connected charts and keeps IDs, normals, triangles',async()=>{
  const before=createDemoMesh({deferAnalysis:true});
  const after=await unwrap(before),expanded=verifyGeometry(before,after);
  assert.equal(after.uvUnwrap.chartCount,6);
  assert.deepEqual(expanded.getAttribute('aId').array,before.geometry.getAttribute('aId').array);
  assert.deepEqual(expanded.getAttribute('aMeshId').array,before.geometry.getAttribute('aMeshId').array);
  assert.equal(estimateUVOverlap(expanded),0);
});
test('unwrapped indexed mesh preserves original normals and ignores old UV layout',async()=>{
  const g=new THREE.SphereGeometry(1,32,16);
  g.getAttribute('uv').array.fill(.5);
  const before=prepareCompactScene(new THREE.Mesh(g),'Sphere');
  const original=before.geometry.getAttribute('uv').array.slice();
  const after=await unwrap(before),expanded=verifyGeometry(before,after);
  assert.ok(after.uvUnwrap.chartCount>1);
  assert.ok(estimateUVOverlap(expanded)<.01);
  assert.deepEqual(before.geometry.getAttribute('uv').array,original,'source UVs must not be changed');
});
test('separate parts on coincident geometry fit in one non-overlapping atlas and retain their materials',async()=>{
  const group=new THREE.Group(),g1=new THREE.PlaneGeometry(1,1),g2=g1.clone();
  g1.deleteAttribute('uv');g2.deleteAttribute('uv');
  group.add(new THREE.Mesh(g1),new THREE.Mesh(g2));
  const before=prepareCompactScene(group,'Two coincident planes');
  assert.equal(before.missingUVs,true);
  const after=await unwrap(before),expanded=verifyGeometry(before,after);
  assert.equal(after.uvUnwrap.chartCount,2);
  assert.deepEqual(after.parts,before.parts.map(p=>({...p,hasUV:true})));
  assert.equal(estimateUVOverlap(expanded),0);
});
test('dense 131,072-triangle grid retains uint32 indices beyond 65,535 and one UV island',async()=>{
  const g=new THREE.PlaneGeometry(1,1,256,256);g.deleteAttribute('uv');
  const before=prepareCompactScene(new THREE.Mesh(g),'Dense plane');
  const after=await unwrap(before);
  assert.equal(after.triangleCount,131072);
  assert.ok(after.geometry.index.array instanceof Uint32Array);
  assert.equal(after.uvUnwrap.chartCount,1);
  verifyGeometry(before,after);
});
test('auto UVs and preserved groups survive compact project save and reload',async()=>{
  const before=prepareCompactScene(new THREE.Mesh(new THREE.BoxGeometry()),'Box'),after=await unwrap(before),g=after.geometry;
  const mesh={position:Array.from(g.getAttribute('position').array),normal:Array.from(g.getAttribute('normal').array),
    uv:Array.from(g.getAttribute('uv').array),index:Array.from(g.index.array),parts:after.parts};
  const data={format:'peent3d',version:2,name:after.name,mesh,baked:false,layers:[]};
  const reloaded=unpackModel((await executeMeshJob('project',{file:new File([JSON.stringify(data)],'test.peent')})).model);
  assert.deepEqual(reloaded.geometry.index.array,g.index.array);
  assert.deepEqual(reloaded.geometry.getAttribute('uv').array,g.getAttribute('uv').array);
  assert.deepEqual(reloaded.parts,after.parts);
  assert.equal(reloaded.missingUVs,false);
});
