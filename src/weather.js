import * as THREE from 'three';
import fragment from './shaders/weather.frag.glsl?raw';
import noise from './shaders/weather-noise.glsl?raw';
export const weatherShader=source=>source.replace('// WEATHER_NOISE',noise);
import vertex from './shaders/quad.vert.glsl?raw';

export function weatherDefaults(layer){
 const profile=/paint|lacquer|coating|enamel/i.test(layer.name)?0:
  /aluminium|aluminum|brass|copper|gold|stainless|titanium/i.test(layer.name)?2:
  layer.metallic>.55||/iron|steel|bare metal/i.test(layer.name)?1:0;
 return {profile,
  scatter:.65,corrosion:1,relief:1,force:.68,radius:.15,angle:20,rain:.6,dust:.5,abrasion:.5,kind:0,time:0,events:0,enabled:true};
}
export function weatherSettings(layer){return layer.weather??=weatherDefaults(layer);}
export class Weather {
 constructor(gpu,target,shader){
  this.gpu=gpu;this.target=target;this.states=new Map();
  const names='Position Normal Edges AO Triangle Runoff Damage Climate Mask Paint RunWidth Pass Kind Count Profile Point Face Force Radius Rain Abrasion Dust Time Seed Angle Scatter Incidence Corrosion'.split(' ');
  this.mat=shader(vertex,weatherShader(fragment),Object.fromEntries(names.map(k=>['u'+k,{value:null}])));
 }
 clear(id){
  const pair=this.states.get(id);
  if(pair){pair.damage?.dispose();pair.climate?.dispose();this.states.delete(id);}
 }
 reset(){
  for(const id of this.states.keys())this.clear(id);
  this.scratch?.dispose();this.scratch=null;
 }
 allocate(size){
  const rt=this.target(size);
  rt.texture.minFilter=rt.texture.magFilter=THREE.LinearFilter;
  const r=this.gpu.renderer;r.setRenderTarget(rt);r.setClearColor(0,0);r.clear();r.setRenderTarget(null);
  return rt;
 }
 duplicate(a,b){
  const pair=this.states.get(a);if(!pair)return;
  const copy={};
  for(const key of ['damage','climate']){
   const src=pair[key],dst=this.allocate(src.width);
   this.gpu.renderer.copyTextureToTexture(src.texture,dst.texture);
   copy[key]=dst;
  }
  this.states.set(b,copy);
 }
 step(layer,kind,hit){
  const g=this.gpu,s=weatherSettings(layer),size=Math.min(g.size,1024);
  let pair=this.states.get(layer.id);
  if(!pair){pair={damage:this.allocate(size),climate:this.allocate(size)};this.states.set(layer.id,pair);}
  if(this.scratch?.width!==pair.damage.width){this.scratch?.dispose();this.scratch=this.allocate(pair.damage.width);}
  const points=[],faces=[],pos=g.bakeGeometry.getAttribute('position');
  // Uniform barycentric contacts, deterministic per event. No CPU raycasts
  // for the automatic impacts, no texture readback during simulation.
  let seed=(s.events+1)*7919;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<8;i++){
   const k=Math.floor(random()*pos.count/3)*3;
   const a=new THREE.Vector3().fromBufferAttribute(pos,k);
   const b=new THREE.Vector3().fromBufferAttribute(pos,k+1).sub(a);
   const c=new THREE.Vector3().fromBufferAttribute(pos,k+2).sub(a);
   const u=Math.sqrt(random()),v=random();
   points.push(a.addScaledVector(b,u*(1-v)).addScaledVector(c,u*v));
   faces.push(b.cross(c).normalize());
  }
  if(hit){points[0]=hit.point;faces[0]=hit.normal;}
  const values={Position:g.maps.position.texture,Normal:g.maps.geometricNormal.texture,Edges:g.maps.edges.texture,
   AO:g.maps.ao.texture,Triangle:g.maps.triangleIndex.texture,Runoff:g.runoff.texture,RunWidth:g.runoff.width,
   Mask:g.smartMasks.get(layer.id)?.texture||g.whiteTexture,Paint:layer.paintMaskEnabled===false?g.whiteTexture:g._mask(layer).texture,
   Incidence:hit&&g.view==='3d'?Math.abs(hit.normal.dot(g.camera.position.clone().sub(hit.point).normalize())):1,
   Scatter:s.scatter??.65,Corrosion:s.corrosion??1,
   Kind:kind,Count:hit?1:8,Profile:s.profile,Point:points,Face:faces,Force:s.force,Radius:s.radius,Rain:s.rain,
   Abrasion:s.abrasion,Dust:s.dust,Time:s.time+1,Seed:s.events+1,Angle:s.angle*Math.PI/180};
  for(const [k,v] of Object.entries(values))this.mat.uniforms['u'+k].value=v;
  for(const [pass,key] of ['damage','climate'].entries()){
   if((kind<=1&&pass===1)||((kind===2||kind===3)&&pass===0))continue;
   this.mat.uniforms.uDamage.value=pair.damage.texture;this.mat.uniforms.uClimate.value=pair.climate.texture;
   this.mat.uniforms.uPass.value=pass;
   g._draw(this.mat,this.scratch);
   [pair[key],this.scratch]=[this.scratch,pair[key]];
  }
  s.events++;if(kind>=4)s.time++;s.enabled=true;
 }
}
