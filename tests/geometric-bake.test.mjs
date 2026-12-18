import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {prepareBakeGeometry} from '../src/geometry.js';
import {buildEdgeNeighborhood} from '../src/edge.js';
import {buildUVSeamAtlas} from '../src/seams.js';

function hinge({height=0,split=true,meshIds=[0,0]}={}){
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute([
  0,0,0, 1,0,0, 0,1,0,
  1,0,0, 0,0,0, 0,-(height===0?1:0),height
 ],3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(split?[
  .05,.1,.45,.1,.05,.45, .95,.55,.55,.55,.55,.9
 ]:[.05,.5,.45,.5,.05,.9,.45,.5,.05,.5,.05,.1],2));
 // Deliberately wrong/split shading normals must never create geometric edges.
 g.setAttribute('normal',new THREE.Float32BufferAttribute([
  0,0,1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0
 ],3));
 g.setAttribute('aMeshId',new THREE.Float32BufferAttribute([...Array(3).fill(meshIds[0]),...Array(3).fill(meshIds[1])],1));
 return g;
}
test('coplanar split UVs and shading normals do not change curvature or geometric normals',()=>{
 for(const split of [true,false]){
  const g=hinge({split}),result=prepareBakeGeometry({geometry:g});
  assert.equal(result.edgeStats.convex,0);assert.equal(result.edgeStats.concave,0);
  assert.ok([...g.getAttribute('aCurvature').array].every(v=>Math.abs(v-.5)<1e-6));
  assert.ok([...g.getAttribute('aSignedMeanCurvature').array].every(v=>Math.abs(v-.5)<1e-6));
  const n=g.getAttribute('aGeometricNormal');
  for(let i=0;i<n.count;i++)assert.deepEqual([n.getX(i),n.getY(i),n.getZ(i)],[0,0,1]);
  const atlas=buildEdgeNeighborhood(g);assert.equal(atlas.segments.length,0);atlas.dispose();
 }
});
test('a genuine 90 degree bend classifies as the same signed feature with or without a UV cut',()=>{
 for(const height of [-1,1]){
  const atlases=[true,false].map(split=>buildEdgeNeighborhood(hinge({height,split})));
  for(const a of atlases){assert.equal(a.segments.length,1);assert.equal(a.segments[0].angle,-height*90);}
  assert.deepEqual(atlases[0].texture.image.data,atlases[1].texture.image.data);
  atlases.forEach(a=>a.dispose());
  const result=prepareBakeGeometry({geometry:hinge({height})});
  assert.equal(result.edgeStats.convex,height<0?1:0);
  assert.equal(result.edgeStats.concave,height>0?1:0);
 }
});
test('true creases are not seam-stitched, while smooth UV cuts are',()=>{
 for(const height of [-1,1]){
  const atlas=buildUVSeamAtlas(hinge({height}));
  assert.equal(atlas.stats.directionalLinks,0);assert.equal(atlas.stats.hardEdges,1);atlas.dispose();
 }
 const atlas=buildUVSeamAtlas(hinge());assert.equal(atlas.stats.directionalLinks,2);atlas.dispose();
});
test('coincident edges on independent meshes never become a geometric feature',()=>{
 const g=hinge({height:1,meshIds:[0,1]}),result=prepareBakeGeometry({geometry:g});
 assert.equal(result.edgeStats.convex+result.edgeStats.concave,0);
 const atlas=buildEdgeNeighborhood(g);assert.equal(atlas.segments.length,0);atlas.dispose();
});
test('unrelated disconnected shells in the same object cannot inherit a nearby edge',()=>{
 const g=hinge({height:1});const pos=[...g.getAttribute('position').array,
   .2,.02,.02, .4,.02,.02, .3,.04,.02];
 const all=new THREE.BufferGeometry();
 all.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 const atlas=buildEdgeNeighborhood(all);
 assert.equal(atlas.segments.length,1);
 assert.equal(atlas.texture.image.data[2*4],0,'Disconnected triangle must not reference the hinge feature');
 atlas.dispose();
});
