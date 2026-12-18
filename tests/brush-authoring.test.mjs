import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {BUILTIN_BRUSHES,normalizeBrush,generateBrushTip,brushTipKey,expandBrushDabs,newBrushPreset,encodeBrushLibrary,parseBrushLibrary,TIP_SIZE,previewDabs} from '../src/brush-authoring.js';
test('all built-in brush tips have unique useful alpha masks and dual/texture settings change them',()=>{
 const tips=BUILTIN_BRUSHES.map(b=>generateBrushTip(b));
 assert.ok(tips.every(a=>a.length===TIP_SIZE**2&&a.some(v=>v>0)&&a.some(v=>v<255)));
 assert.ok(new Set(tips.map(a=>Buffer.from(a).toString('base64'))).size===tips.length);
 const hard=normalizeBrush({shape:0,hardness:.9});
 assert.notDeepEqual(generateBrushTip(hard),generateBrushTip({...hard,grain:.95,textureType:2}));
 assert.notDeepEqual(generateBrushTip(hard),generateBrushTip({...hard,dual:true,dualMode:'multiply',dualShape:4}));
 assert.notEqual(brushTipKey(hard),brushTipKey({...hard,grain:.5}));
 assert.ok(previewDabs({...hard,count:3,scatter:1},240,100).dabs.length>10);
});
test('shape, transfer and scattering dynamics are deterministic across batches',()=>{
 const b=normalizeBrush({count:4,scatter:2,bothAxes:false,sizeJitter:1,minSize:.3,angleJitter:1,roundnessJitter:.8,minRoundness:.4,flowJitter:.8,flowPressure:false});
 const normal=new THREE.Vector3(0,0,1),base=[0,10,20].map(x=>({point:new THREE.Vector3(x,0,0),normal,pressure:.4}));
 const a=expandBrushDabs(base,b,10,{screen:true,seed:42,index:0});
 assert.equal(a.length,12);
 assert.ok(a.every((d,i)=>d.point.x===base[Math.floor(i/4)].point.x&&d.pressure===1&&Math.abs(d.tip[0])>=.3&&Math.abs(d.tip[1])>=.4&&d.tip[3]>=.2));
 assert.ok(a.some(d=>d.point.y!==0));assert.ok(new Set(a.map(d=>d.tip[2])).size>1);
 const split=[...expandBrushDabs(base.slice(0,1),b,10,{screen:true,seed:42,index:0}),...expandBrushDabs(base.slice(1),b,10,{screen:true,seed:42,index:1,previous:base[0]})];
 assert.deepEqual(split,a);
});
test('custom tips, settings and IDs round-trip through the versioned gallery',()=>{
 const bytes=Uint8Array.from({length:TIP_SIZE**2},(_,i)=>i%TIP_SIZE<64?255:0);
 const b=newBrushPreset({shape:6,tipImage:btoa(String.fromCharCode(...bytes)),screenSize:100,scatter:8,count:8,dual:true,flowJitter:.5},'My stamp');
 const raw=encodeBrushLibrary([b]),restored=parseBrushLibrary(raw);
 assert.deepEqual(restored,[b]);assert.equal(restored[0].name,'My stamp');
 assert.deepEqual(generateBrushTip({...b,grain:0,dual:false,tipInvert:false}),bytes);
 assert.equal(normalizeBrush({shape:6,tipImage:'invalid'}).shape,0);
 assert.equal(normalizeBrush({scatter:999,count:99}).scatter,10);
 assert.equal(normalizeBrush({scatter:999,count:99}).count,8);
 assert.throws(()=>encodeBrushLibrary([b,b]),/duplicate/);
});
