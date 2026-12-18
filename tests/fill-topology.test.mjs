import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import fixture from './fill-fixture.cjs';
import {parseCompactOBJ} from '../src/obj-import.js';
import {expandForBake} from '../src/compact-geometry.js';
import {buildFillTopology} from '../src/fill-topology.js';
import {packModel,unpackModel,executeMeshJob,packGeometry} from '../src/mesh-jobs.js';
import {unwrapPackedModel} from '../src/uv-unwrap.js';

test('fill groups distinguish source polygons, physical mesh connectivity and UV seams',async()=>{
 const model=parseCompactOBJ(fixture.obj,'fixture.obj');
 assert.deepEqual([...model.polygonIds],[0,0,1,1,2,2,3,3]);
 const g=expandForBake(model);
 const groups=await executeMeshJob('fillTopology',{geometry:packGeometry(g)});
 assert.deepEqual([...groups.mesh],[0,0,0,0,0,0,6,6]);
 assert.deepEqual([...groups.uv],[0,0,0,0,4,4,6,6]);
 const after=unpackModel(await unwrapPackedModel(packModel(model),{resolution:256,padding:4}));
 assert.deepEqual([...after.polygonIds],[...model.polygonIds]);
 assert.deepEqual([...buildFillTopology(expandForBake(after)).mesh],[...groups.mesh]);
});

test('project restore retains polygon IDs while triangulated OBJ needs no mapping',async()=>{
 const m=parseCompactOBJ(fixture.obj,'fixture.obj');
 const g=m.geometry;
 const project={format:'peent3d',version:2,name:m.name,mesh:{
  position:[...g.getAttribute('position').array],uv:[...g.getAttribute('uv').array],
  index:[...g.index.array],parts:m.parts,polygonIds:[...m.polygonIds]
 }};
 const loaded=await executeMeshJob('project',{file:new Blob([JSON.stringify(project)])});
 assert.deepEqual([...loaded.model.polygonIds],[...m.polygonIds]);
 project.mesh.polygonIds[0]=-1;
 await assert.rejects(executeMeshJob('project',{file:new Blob([JSON.stringify(project)])}),/Invalid polygon IDs/);
 const tri=parseCompactOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3','tri.obj');
 assert.equal(tri.polygonIds,null);
});

test('UV overlaps, vertex-only contact, distinct mesh IDs and nonmanifold UV splits are not incorrectly merged',()=>{
 const g=new THREE.BufferGeometry();
 // Triangles 0,1,2 share a 3D edge; 2 matches 1 at the UV edge but not 0.
 // 3 touches a single vertex, 4 duplicates triangle 0 in a different mesh.
 const pos=[0,0,0,1,0,0,0,1,0, 1,0,0,0,0,0,0,-1,0, 0,0,0,1,0,0,0,0,1,
  0,1,0,1,2,0,0,2,0, 0,0,0,1,0,0,0,1,0];
 const uv=[0,0,1,0,0,1, .8,.5,.5,.5,.5,.8, .5,.5,.8,.5,.8,.8, 0,0,1,0,0,1, 0,0,1,0,0,1];
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
 g.setAttribute('aMeshId',new THREE.Float32BufferAttribute([...Array(12).fill(0),1,1,1],1));
 const groups=buildFillTopology(g);
 assert.deepEqual([...groups.mesh],[0,0,0,3,4]);
 assert.deepEqual([...groups.uv],[0,1,1,3,4]);
});
