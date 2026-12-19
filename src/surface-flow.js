import * as THREE from 'three';
import quad from './shaders/quad.vert.glsl?raw';
import drainage from './shaders/drainage.frag.glsl?raw';
import transport from './shaders/transport.vert.glsl?raw';

export class SurfaceFlow {
 constructor(gpu,target,shader){
  this.gpu=gpu;this.target=target;
  const uniforms=names=>Object.fromEntries(names.split(' ').map(k=>['u'+k,{value:null}]));
  this.map=shader(quad,drainage,uniforms('Position Normal Triangle Edges Seams Width'));
  this.scatter=shader(transport,'precision highp float; in vec4 flux; out vec4 frag; void main(){frag=flux;}',
   uniforms('Position Normal Climate Deposits Mask Paint Links Kind Wash Dose Radius Start End Face'));
  Object.assign(this.scatter,{transparent:true,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,
   blendDst:THREE.OneFactor,blendEquation:THREE.AddEquation});
  this.points=new THREE.Points(new THREE.BufferGeometry(),this.scatter);
  this.points.frustumCulled=false;
  this.scene=new THREE.Scene();this.scene.add(this.points);
 }
 reset(){this.links?.dispose();this.flux?.dispose();this.source=null;}
 dispose(){this.reset();this.points.geometry.dispose();this.scatter.dispose();this.map.dispose();}
 update(pair,v){
  const g=this.gpu,size=pair.damage.width;
  const bind=(mat,values)=>{for(const [k,u] of Object.entries(mat.uniforms))u.value=values[k.slice(1)];};
  if(this.source!==v.Position){
   this.reset();
   this.links=this.target(size);this.flux=this.target(size);
   bind(this.map,{...v,Seams:g.uvSeams.texture,Width:g.uvSeams.width});
   g._draw(this.map,this.links);
   this.points.geometry.setDrawRange(0,2*size*size);
   this.source=v.Position;
  }
  bind(this.scatter,{...v,Climate:pair.climate.texture,Deposits:pair.deposits.texture,
   Links:this.links.texture,End:v.Point[0],Face:v.Face[0]});
  const r=g.renderer;
  r.setRenderTarget(this.flux);r.setClearColor(0,0);
  r.render(this.scene,g.quadCamera);
  r.setRenderTarget(null);r.setClearColor(0x11151c,1);
  return this.flux.texture;
 }
}
