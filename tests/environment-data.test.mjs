import test from 'node:test';
import assert from 'node:assert/strict';
import {DataUtils} from 'three';
import {decodeDome,downsampleDome,makePresetDome,normalizeLighting,readDomeHeader} from '../src/environment-data.js';
function hdr(w,h){
 const head=Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y '+h+' +X '+w+'\n');
 return Buffer.concat([head,Buffer.from(Array.from({length:w*h},()=>[128,64,32,132]).flat())]);
}
const arrayBuffer=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
test('Radiance decoder preserves linear HDR energy and orientation',()=>{
 const d=decodeDome(arrayBuffer(hdr(64,32)),'sky.hdr');
 assert.equal(d.width,64);assert.equal(d.height,32);assert.equal(d.flipY,true);
 const rgb=Array.from(d.data.slice(0,4),DataUtils.fromHalfFloat);
 assert.ok(rgb.slice(0,3).every((v,i)=>Math.abs(v-[8,4,2][i])<.05));assert.equal(rgb[3],1);
});
test('Reject unsafe or non-panoramic dimensions before decode',()=>{
 assert.throws(()=>readDomeHeader(arrayBuffer(hdr(4,4)),'bad.hdr'),/2:1/);
 const large=Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 8192 +X 16384\n');
 assert.throws(()=>readDomeHeader(arrayBuffer(large),'giant.hdr'),/too large/);
 assert.throws(()=>decodeDome(arrayBuffer(Buffer.from('not HDR')),'bad.hdr'),/Invalid/);
});
test('Downsampling averages HDR radiance, sanitizes nonfinite/negative values, sets opaque alpha',()=>{
 const d=downsampleDome(new Float32Array([0,2,4,0,8,-3,NaN,0]),2,1,1);
 assert.deepEqual(Array.from(d.data,DataUtils.fromHalfFloat),[4,1,2,1]);
});
test('Original presets contain HDR highlights and sane persisted lighting settings',()=>{
 const d=makePresetDome('studio');assert.ok(d.data.some(v=>DataUtils.fromHalfFloat(v)>3));
 assert.equal(normalizeLighting({intensity:12,rotation:400,exposure:-1}).intensity,4);
 assert.equal(normalizeLighting({rotation:400}).rotation,180);
});
test('Uncompressed RGB half-float OpenEXR preserves HDR values',()=>{
 const w=64,h=32;
 const i32=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b;};
 const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b;};
 const str=s=>Buffer.from(s+'\0');
 const attr=(name,type,data)=>Buffer.concat([str(name),str(type),i32(data.length),data]);
 const box=Buffer.concat([i32(0),i32(0),i32(w-1),i32(h-1)]);
 const channels=Buffer.concat([...['B','G','R'].map(name=>Buffer.concat([str(name),i32(1),i32(0),i32(1),i32(1)])),Buffer.from([0])]);
 const header=Buffer.concat([i32(20000630),i32(2),attr('channels','chlist',channels),attr('compression','compression',Buffer.from([0])),attr('dataWindow','box2i',box),attr('displayWindow','box2i',box),attr('lineOrder','lineOrder',Buffer.from([0])),attr('pixelAspectRatio','float',f32(1)),attr('screenWindowCenter','v2f',Buffer.concat([f32(0),f32(0)])),attr('screenWindowWidth','float',f32(1)),Buffer.from([0])]);
 const offsets=Buffer.alloc(h*8);
 const rows=[];
 for(let y=0;y<h;y++){
  const data=Buffer.alloc(w*3*2);
  for(let c=0;c<3;c++)for(let x=0;x<w;x++)data.writeUInt16LE(DataUtils.toHalfFloat([2,4,8][c]),(c*w+x)*2);
  offsets.writeBigUInt64LE(BigInt(header.length+offsets.length+y*(8+data.length)),y*8);
  rows.push(Buffer.concat([i32(y),i32(data.length),data]));
 }
 const d=decodeDome(arrayBuffer(Buffer.concat([header,offsets,...rows])),'sky.exr');
 assert.equal(d.flipY,false);assert.equal(d.width,w);assert.equal(d.height,h);
 assert.deepEqual(Array.from(d.data.slice(0,4),DataUtils.fromHalfFloat),[8,4,2,1]);
});
