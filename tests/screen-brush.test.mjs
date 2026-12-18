import test from 'node:test';
import assert from 'node:assert/strict';
import {screenBrushHit,spacedDabs} from '../src/brush-presets.js';
test('projected brush coordinates use a viewport-local bottom-left screen plane',()=>{
 const rect={left:300,top:100,bottom:600,width:800,height:500};
 const hit=screenBrushHit({clientX:340,clientY:120,pointerType:'pen',pressure:.25},rect);
 assert.deepEqual(hit.point.toArray(),[40,480,0]);
 assert.deepEqual(hit.normal.toArray(),[0,0,1]);assert.equal(hit.pressure,.25);
 const outside=screenBrushHit({clientX:290,clientY:620},rect);
 assert.deepEqual(outside.point.toArray(),[-10,-20,0]);
});
test('screen dabs interpolate in logical pixels across underlying geometry',()=>{
 const rect={left:0,top:0,bottom:500,width:900,height:500};
 const from=screenBrushHit({clientX:100,clientY:250,pointerType:'pen',pressure:.2},rect);
 const to=screenBrushHit({clientX:200,clientY:250,pointerType:'pen',pressure:1},rect);
 const dabs=spacedDabs(from,to,20,.25,{max:96});
 assert.equal(dabs.length,20);
 assert.ok(dabs.every(d=>d.point.y===250&&d.point.z===0));
 assert.equal(dabs.at(-1).point.x,200);assert.equal(dabs.at(-1).pressure,1);
});
