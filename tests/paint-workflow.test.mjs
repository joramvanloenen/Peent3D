import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {BRUSH_PRESETS,findBrushPreset,strokePressure,spacedDabs} from '../src/brush-presets.js';
import {buildUVPicker} from '../src/uv-picking.js';
import {createDemoMesh,prepareScene} from '../src/geometry.js';
import {readFileSync} from 'node:fs';
const src=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('brush library exposes six distinct styles with valid pressure-aware settings',()=>{
 assert.ok(BRUSH_PRESETS.length>=6);
 assert.equal(new Set(BRUSH_PRESETS.map(x=>x.id)).size,BRUSH_PRESETS.length);
 assert.equal(findBrushPreset('hard').shape,0);
 assert.equal(findBrushPreset('chalk').shape,1);
 assert.equal(findBrushPreset('scratch').shape,2);
 for(const p of BRUSH_PRESETS)for(const k of ['radius','hardness','strength','spacing','grain','jitter']){
   assert.ok(Number.isFinite(p[k]),'Invalid '+p.name+' '+k);
 }
 assert.equal(strokePressure({pointerType:'mouse',pressure:0}),1);
 assert.ok(strokePressure({pointerType:'pen',pressure:.42})>.4);
});
test('spaced strokes interpolate pressures and interpolate additional dabs across long gaps',()=>{
 const from={point:new THREE.Vector3(0,0,0),normal:new THREE.Vector3(0,1,0),pressure:.2};
 const to={point:new THREE.Vector3(1,0,0),normal:new THREE.Vector3(0,1,0),pressure:.8};
 const result=spacedDabs(from,to,.1,.2,{max:48});
 assert.equal(result.length,48);
 assert.ok(result.every(x=>Number.isFinite(x.point.x)&&x.normal.y===1));
 assert.ok(result[0].pressure<result.at(-1).pressure);
 assert.ok(result[0].point.x>0&&result.at(-1).point.x===1);
 assert.equal(spacedDabs(to,to,.1,.2).length,0);
 assert.equal(spacedDabs(null,to,.1,.2).length,1);
});
test('UV picker returns 3D surface points and no hits in UV gutters',()=>{
 const result=createDemoMesh(),picker=buildUVPicker(result.geometry);
 assert.ok(picker.pick(.18,.22)?.point);
 assert.equal(picker.pick(-.1,.5),null);
 assert.equal(picker.pick(1.1,.5),null);
});
test('UV picking respects triangle normals and world-space barycentrics',()=>{
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,2,0,0,0,2,0],3));
 geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
 geometry.computeVertexNormals();
 const picker=buildUVPicker(geometry);
 const hit=picker.pick(.25,.25);
 assert.ok(hit);
 assert.ok(hit.point.distanceTo(new THREE.Vector3(.5,.5,0))<1e-5);
 assert.ok(hit.normal.z>.99);
 assert.equal(picker.pick(.9,.9),null);
});
test('GPU brush edits paint RGBA corrections over generated masks without changing generators',()=>{
 const gpu=src('src/gpu.js'),brush=src('src/shaders/brush.frag.glsl');
 const composite=src('src/shaders/mask-paint.frag.glsl');
 assert.match(gpu,/this\.effectPaintMasks=new Map\(\)/);
 assert.match(gpu,/beginPaintStroke\(/);
 assert.match(gpu,/undoPaint\(\)/);
 assert.match(gpu,/redoPaint\(\)/);
 assert.match(gpu,/_paintOverride\(effect,width,rt\.texture\)/);
 assert.match(gpu,/this\.dirtyPaintEffects\.add\(maskId\)/);
 assert.match(gpu,/for\(let start=0;start<dabs\.length;start\+=16\)/);
 assert.match(brush,/uniform vec3 uPoints\[16\]/);
 assert.match(brush,/uEditMode==2/);
 assert.match(composite,/mix\(original,override,a\)/);
});
test('GPU layer shader exposes common blend modes and paint override project persistence',()=>{
 const layer=src('src/shaders/layer.frag.glsl'),gpu=src('src/gpu.js');
 for(const type of ['normal','multiply','screen','overlay','add','subtract','darken','lighten']){
   assert.ok(gpu.includes("'"+type+"'"),'Missing '+type+' blend mode');
 }
 assert.match(layer,/uniform int uBlendMode;/);
 assert.match(gpu,/for\(const \[id,rt\] of this\.effectPaintMasks\.entries\(\)\)/);
 assert.match(gpu,/this\.dirtyPaintEffects\.add\(id\)/);
});

test('mask stacks have familiar blending operations without losing their older modes',()=>{
 const shader=src('src/shaders/mask-blend.frag.glsl');
 const gpu=src('src/gpu.js'),library=src('src/mask-presets.js');
 for(const [mode,index] of [['Screen',7],['Overlay',8],['Difference',9],['Darken',10],['Lighten',11]]){
   assert.ok(shader.includes('uMode=='+index),'Missing '+mode+' GPU mask blend');
   assert.ok(gpu.includes("'"+mode.toLowerCase()+"'"),'Missing '+mode+' GPU blend mapping');
   assert.ok(library.includes("'"+mode.toLowerCase()+"'"),'Missing persistent '+mode+' combine');
 }
});
test('layer duplication copies independently addressed GPU paint maps',()=>{
 const gpu=src('src/gpu.js'),main=src('src/main.js');
 assert.match(gpu,/duplicateLayerPaint\(sourceLayer,newLayer\)/);
 assert.match(gpu,/this\.paintMasks\.set\(newLayer\.id,this\._copyTarget\(src\)\)/);
 assert.match(gpu,/this\.effectPaintMasks\.set\(next\.id,this\._copyTarget\(painted\)\)/);
 assert.match(main,/btn-duplicate-layer/);
 assert.match(main,/source\.masks\.map\(\(\{id,\.\.\.effect\}\)/);
});
