import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,Vector3 as V,Triangle} from 'three';
import {bombard,sweep} from '../src/bombard.js';

test('continuous metal impact resolves the front surface even for a thin target',()=>{
 const axes=[new V(1,0,0),new V(0,1,0),new V(0,0,1)];
 const vertices=[];
 for(const x of [-.1,.1])for(const y of [-.1,.1])for(const z of [-.1,.1])vertices.push(new V(x,y,z));
 const block={edges:axes,normals:axes,vertices};
 const panel=new Triangle(new V(-1,-1,0),new V(1,-1,0),new V(0,1,0));
 const cast=(x,max)=>sweep(block,new V(x,0,4),new V(0,0,-1),panel,max);
 assert.equal(cast(0,5).distance,3.9);
 assert.equal(cast(0,3.8),null);
 assert.equal(cast(2,5),null);
});

test('fragments strike outside faces, with more sliding and indentation at higher speed',()=>{
 const mesh=new BoxGeometry(2,2,2).toNonIndexed();
 const launch=speed=>bombard(mesh,{seed:12,count:48,radius:.1,speed});
 const slow=launch(.5),fast=launch(3);
 assert.equal(fast.length,48);
 assert.equal(new Set(fast.map(h=>h.type)).size,3);
 assert.ok(fast.some(h=>h.length>.05)&&fast.some(h=>h.depth>1));
 fast.forEach((h,i)=>{
  const n=new V().fromArray(h.normal);
  assert.ok(Math.abs(n.dot(new V().fromArray(h.point))-1)<1e-6);
  assert.ok(Math.abs(n.dot(new V().fromArray(h.axis)))<1e-6);
  assert.deepEqual(h.point,slow[i].point);
  assert.ok(h.length>=slow[i].length&&h.depth>=slow[i].depth);
 });
});
