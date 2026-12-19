import {SurfaceFlow} from './surface-flow.js';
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
  noiseSize:1,launch:2.4,fragment:.11,shots:48,shape:0,wash:1,speed:20,mud:.45,sand:.4,leaves:.25,saturation:.46,scatter:.65,corrosion:1,relief:1,force:.68,radius:.15,angle:20,rain:.6,dust:.5,abrasion:.5,kind:0,time:0,events:0,enabled:true};
}
export function weatherSettings(layer){return layer.weather??=weatherDefaults(layer);}
export class Weather {
 constructor(gpu,target,shader){
  this.flow=new SurfaceFlow(gpu,target,shader);this.gpu=gpu;this.target=target;this.states=new Map();
  const names='Position Normal Edges AO Triangle Runoff Damage Climate Mask Paint RunWidth Pass Kind Count Profile Point Face Force Radius Rain Abrasion Dust Seed Angle Scatter Incidence Corrosion NoiseSize Deposits Supply Start Dose Flux Wash Axis Strike'.split(' ');
  this.mat=shader(vertex,weatherShader(fragment),Object.fromEntries(names.map(k=>['u'+k,{value:null}])));
 }
 clear(id){
  const pair=this.states.get(id);
  if(pair){pair.damage?.dispose();pair.climate?.dispose();pair.deposits?.dispose();this.states.delete(id);}
 }
 reset(){
  for(const id of this.states.keys())this.clear(id);
  this.positionCache?.dispose();this.positionCache=null;this.positionSource=null;
  this.flow.reset();this.scratch?.dispose();this.scratch=null;
 }
 // At 2K the distance between neighbours can be smaller than one half-float
 // increment. Keep a single full-precision field shared by all weather layers.
 positions(){
  const g=this.gpu,source=g.maps.position.texture;
  if(this.positionSource===source)return this.positionCache.texture;
  if(!g.uvMesh||!g.renderer.extensions.has('EXT_color_buffer_float'))return source;
  this.positionCache?.dispose();
  const rt=this.positionCache=this.target(g.size,THREE.FloatType);
  // Retain the saved bake's conservative coverage and gutters, then overwrite
  // only actual surface samples with unrounded UV-interpolated positions.
  const copy=new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vertex,
   uniforms:{src:{value:source}},depthTest:false,depthWrite:false,
   fragmentShader:`precision highp float;uniform highp sampler2D src;out vec4 frag;
    void main(){frag=texelFetch(src,ivec2(gl_FragCoord.xy),0);}`});
  const surface=new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,side:THREE.DoubleSide,
   depthTest:false,depthWrite:false,
   vertexShader:`precision highp float;in vec3 position;in vec2 uv;out vec3 p;
    void main(){p=position;gl_Position=vec4(uv*2.-1.,0.,1.);}`,
   fragmentShader:`precision highp float;in vec3 p;out vec4 frag;void main(){frag=vec4(p,1.);}`});
  const auto=g.renderer.autoClear;
  try{
   g._draw(copy,rt);
   g.renderer.autoClear=false;
   g._draw(surface,rt,g.uvScene);
  }finally{g.renderer.autoClear=auto;copy.dispose();surface.dispose();}
  this.positionSource=source;
  return rt.texture;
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
  for(const key of Object.keys(pair)){
   const src=pair[key],dst=this.allocate(src.width);
   this.gpu.renderer.copyTextureToTexture(src.texture,dst.texture);
   copy[key]=dst;
  }
  this.states.set(b,copy);
 }
 step(layer,kind,hit,start=hit,dose=1,impacts=null){
  const g=this.gpu,s=weatherSettings(layer),size=g.size;
  let pair=this.states.get(layer.id);
  if(pair&&pair.damage.width!==size){
   // Older projects stored a capped simulation. Resample once on the GPU
   // before further editing, without re-running earlier weather events.
   const copy=new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vertex,depthTest:false,depthWrite:false,
    fragmentShader:'precision highp float; in vec2 vUv; uniform sampler2D source; out vec4 frag; void main(){frag=texture(source,vUv);}',
    uniforms:{source:{value:null}}});
   for(const key of Object.keys(pair)){
    const old=pair[key];pair[key]=this.allocate(size);
    copy.uniforms.source.value=old.texture;g._draw(copy,pair[key]);old.dispose();
   }
   copy.dispose();
  }
  if(!pair){pair={damage:this.allocate(size),climate:this.allocate(size)};this.states.set(layer.id,pair);}
  const aging=kind>=4&&kind!==7,rinse=kind===8;
  if(aging&&!pair.deposits)pair.deposits=this.allocate(pair.damage.width);
  if(this.scratch?.width!==pair.damage.width){this.scratch?.dispose();this.scratch=this.allocate(pair.damage.width);}
  const points=[],faces=[],axes=[],strikes=[];
  for(let i=0;i<8;i++){
   const h=impacts?.[i];
   points.push(h?new THREE.Vector3().fromArray(h.point):hit?.point||new THREE.Vector3());
   faces.push(h?new THREE.Vector3().fromArray(h.normal):hit?.normal||new THREE.Vector3());
   axes.push(h?new THREE.Vector3().fromArray(h.axis):new THREE.Vector3());
   strikes.push(h?new THREE.Vector4(h.width,h.depth,h.shear,h.length):new THREE.Vector4());
  }
  const values={Position:this.positions(),Normal:g.maps.geometricNormal.texture,Edges:g.maps.edges.texture,
   AO:g.maps.ao.texture,Triangle:g.maps.triangleIndex.texture,Runoff:g.runoff.texture,RunWidth:g.runoff.width,
   Mask:g.smartMasks.get(layer.id)?.texture||g.whiteTexture,Paint:layer.paintMaskEnabled===false?g.whiteTexture:g._mask(layer).texture,
   Axis:axes,Strike:strikes,Wash:s.wash??1,Supply:rinse?new THREE.Vector3():new THREE.Vector3(s.mud??.45,s.sand??.4,s.leaves??.25),
   Start:start?.point||points[0],Dose:dose,
   Incidence:hit&&g.view==='3d'?Math.abs(hit.normal.dot(g.camera.position.clone().sub(hit.point).normalize())):1,
   Scatter:s.scatter??.65,NoiseSize:s.noiseSize??1,Corrosion:rinse?0:s.corrosion??1,
   Kind:kind,Count:impacts?.length??(hit?1:0),Profile:s.profile,Point:points,Face:faces,Force:s.force,Radius:s.radius,Rain:rinse?1:s.rain,
   Abrasion:rinse?0:s.abrasion,Dust:rinse?0:s.dust,Seed:s.events+1,Angle:s.angle*Math.PI/180};
  values.Flux=aging?this.flow.update(pair,values):g.whiteTexture;
  for(const [k,v] of Object.entries(values))this.mat.uniforms['u'+k].value=v;
  for(const [pass,key] of ['damage','climate','deposits'].entries()){
   if(pass===2&&!aging||kind===7&&pass>0)continue;
   if((kind<=1&&pass===1)||((kind===2||kind===3)&&pass===0))continue;
   this.mat.uniforms.uDeposits.value=pair.deposits?.texture||g.whiteTexture;
   this.mat.uniforms.uDamage.value=pair.damage.texture;this.mat.uniforms.uClimate.value=pair.climate.texture;
   this.mat.uniforms.uPass.value=pass;
   g._draw(this.mat,this.scratch);
   [pair[key],this.scratch]=[this.scratch,pair[key]];
  }
  s.events++;if(aging&&kind!==6)s.time++;s.enabled=true;
 }
}
