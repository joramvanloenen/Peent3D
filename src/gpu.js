import {Weather,weatherShader} from './weather.js';
import {layerTextureMaps,textureComponentIndex} from './texture-sets.js';
import * as THREE from 'three';
import {isModifier} from './mask-types.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {runBakeAnalysis,expandBakeMesh,prepareFillTopology} from './worker-client.js';
import {attachAttributes,unpackAtlas,packGeometry,unpackGeometry} from './mesh-jobs.js';
import seamStitchFrag from './shaders/seam-stitch.frag.glsl?raw';
import maskBlendFrag from './shaders/mask-blend.frag.glsl?raw';
import uvVert from './shaders/uv.vert.glsl?raw';
import uvFrag from './shaders/uv.frag.glsl?raw';
import featureEdgesFrag from './shaders/feature-edges.frag.glsl?raw';
import featurePreviewFrag from './shaders/feature-preview.frag.glsl?raw';
import quadVert from './shaders/quad.vert.glsl?raw';
import rayFrag from './shaders/ray.frag.glsl?raw';
import layerFrag from './shaders/layer.frag.glsl?raw';
import smartFrag from './shaders/smart.frag.glsl?raw';
import {floatAtlas} from './atlas.js';
import {normalizeBrush,brushTipKey,generateBrushTip,TIP_SIZE} from './brush-authoring.js';
import regionFillFrag from './shaders/region-fill.frag.glsl?raw';
import brushFrag from './shaders/brush.frag.glsl?raw';
import paintDepthVert from './shaders/paint-depth.vert.glsl?raw';
import paintDepthFrag from './shaders/paint-depth.frag.glsl?raw';
import maskPaintFrag from './shaders/mask-paint.frag.glsl?raw';
import {buildUVPicker} from './uv-picking.js';
import normalFrag from './shaders/normal.frag.glsl?raw';
import copyFrag from './shaders/copy.frag.glsl?raw';
import padFrag from './shaders/pad.frag.glsl?raw';

const CHANNELS=['baseColor','roughness','metalness','height','normalDetail','materialAO'];
const OPTIONAL_CHANNELS=['normalDetail','materialAO'];
const textureSlot=name=>name==='normalDetail'?'normal':name;
const BLEND_MODES=['normal','multiply','screen','overlay','add','subtract','darken','lighten'];
const MESH_MAPS=['position','worldNormal','curvature','id','elevation','normal','opacity','signedMeanCurvature','triangleIndex','geometricNormal'];
export const MAP_NAMES=['baseColor','roughness','metalness','normal','height','materialAO','position','worldNormal','curvature','signedMeanCurvature','id','elevation','opacity','ao','bentNormal','thickness','edgeAngles','cavity'];

function target(size,type=THREE.HalfFloatType,filter=THREE.NearestFilter){
  const rt=new THREE.WebGLRenderTarget(size,size,{type,format:THREE.RGBAFormat,
    minFilter:filter,magFilter:filter,
    generateMipmaps:false,depthBuffer:false,stencilBuffer:false});
  rt.texture.colorSpace=THREE.NoColorSpace;
  return rt;
}
function shader(vertex,fragment,uniforms){
  return new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:vertex,fragmentShader:fragment,
    side:THREE.DoubleSide,depthTest:false,depthWrite:false,transparent:false,uniforms});
}
function U(value){return {value};}
function disposeTargets(collection){
  if(Array.isArray(collection)) collection.forEach(disposeTargets);
  else if(collection?.dispose) collection.dispose();
  else if(collection && typeof collection==='object') Object.values(collection).forEach(disposeTargets);
}

export class PeentGPU {
  constructor(element){
    this.element=element;this.weather=new Weather(this,target,shader);
    this.renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.15;
    element.appendChild(this.renderer.domElement);
    this.renderer.setSize(element.clientWidth,element.clientHeight,false);
    this.scene=new THREE.Scene();
    this.camera=new THREE.PerspectiveCamera(45,1,.05,100);
    this.camera.position.set(2.8,2.2,3.7);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    this.controls.enableDamping=true;
    this._needsRender=true;this._deferPresentation=false;
    this.controls.addEventListener('change',()=>{this._needsRender=true;});
    this.controls.minDistance=.7;
    this.controls.maxDistance=22;
    this.controls.target.set(0,0,0);
    const hemi=new THREE.HemisphereLight(0xcad8ec,0x28313c,2.2);this.scene.add(hemi);
    const key=new THREE.DirectionalLight(0xffedd9,3.0);key.position.set(3,6,4);this.scene.add(key);
    const fill=new THREE.DirectionalLight(0x9bcade,1.3);fill.position.set(-5,2,-3);this.scene.add(fill);
    this.classicLights=[hemi,key,fill];this.environmentTarget=null;this.lightingSettings=null;
    this.grid=new THREE.GridHelper(8,16,0x3b3b3b,0x303030);
    this.scene.add(this.grid);
    this.previewMaterial=new THREE.MeshStandardMaterial({color:0xffffff,metalness:0,roughness:.65,side:THREE.DoubleSide});
    this.uvScene=new THREE.Scene();
    this.quadScene=new THREE.Scene();
    this.quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial());
    this.quadScene.add(this.quad);
    this.quadCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    this.uvViewScene=new THREE.Scene();
    this.viewQuad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial({toneMapped:false}));
    this.uvViewScene.add(this.viewQuad);
    this.uvLayoutMaterial=shader(
      `precision highp float; in vec2 uv; in float aUVChart; uniform vec2 uScale; flat out float vChart;
       void main(){vChart=aUVChart;gl_Position=vec4((uv*2.-1.)*uScale,0.,1.);}`,
      `precision highp float; flat in float vChart; out vec4 frag;
       void main(){float t=fract(sin(vChart*71.71)*43758.54); vec3 c=mix(vec3(.30,.49,.59),vec3(.69,.45,.28),t);
       frag=vec4(c,1.);}`,{uScale:U(new THREE.Vector2(1,1))});
    this.uvLayoutMaterial.defaultAttributeValues.aUVChart=[0];
    this.uvLayoutMesh=null;
    this.viewCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    this.raycaster=new THREE.Raycaster();
    this.size=2048;this.sampleCount=16;this.rayDistance=.35;
    this.maps={};this.composites=[];this.padded={};this.paintMasks=new Map();this.smartMasks=new Map();
    this.effectMasks=new Map();this.dirtyEffects=new Set();this.edgeMaps=new Map();this.imageTextures=new Map();
    this.effectPaintMasks=new Map();this.effectPaintComposites=new Map();
    this.dirtyPaintEffects=new Set();this.paintUndo=[];this.paintRedo=[];
    this.brushScratch=null;this.brushMaterial=null;this.maskPaintMaterial=null;
    this.screenDepthScene=new THREE.Scene();
    this.screenDepthTarget=null;this.screenDepthKey=null;this.screenDepthMesh=null;
    this.screenStrokeActive=false;
    this.whiteTexture=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1,THREE.RGBAFormat);this.whiteTexture.needsUpdate=true;
    this.dirtyFrom=0;
    this.seamFixEnabled=true;this.seamFixWidth=3.5;
    this.dirtyChannels=new Set(CHANNELS);
    this.dirtySmart=new Set();
    this.interactive=false;
    this.view='3d';this.channel='material';this.layers=[];
    this.gpuName=this.renderer.getContext().getParameter(this.renderer.getContext().RENDERER)||'WebGL2';
    this._resizer=new ResizeObserver(()=>this.resize());
    this._resizer.observe(element);
    this._running=true;
    this._animate();
  }
  setEnvironment(dome){
    let target=null;
    if(dome){
      const texture=new THREE.DataTexture(dome.data,dome.width,dome.height,THREE.RGBAFormat,THREE.HalfFloatType);
      texture.colorSpace=THREE.LinearSRGBColorSpace;texture.mapping=THREE.EquirectangularReflectionMapping;
      texture.flipY=dome.flipY;texture.minFilter=texture.magFilter=THREE.LinearFilter;texture.needsUpdate=true;
      const generator=new THREE.PMREMGenerator(this.renderer);
      try{target=generator.fromEquirectangular(texture);}
      finally{texture.dispose();generator.dispose();}
    }
    const previous=this.environmentTarget;
    this.environmentTarget=target;
    this.scene.environment=target?.texture||null;
    this.scene.background=null;
    for(const light of this.classicLights)light.visible=!target;
    if(this.lightingSettings)this.setLightingSettings(this.lightingSettings);
    previous?.dispose();
    this._needsRender=true;
  }
  setLightingSettings(settings){
    this.lightingSettings={...settings};
    this.scene.environmentIntensity=settings.intensity;
    this.scene.environmentRotation.set(0,THREE.MathUtils.degToRad(settings.rotation),0);
    this.scene.backgroundRotation.copy(this.scene.environmentRotation);
    this.scene.backgroundIntensity=settings.intensity;
    this.scene.backgroundBlurriness=settings.blur;
    this.renderer.toneMappingExposure=settings.exposure;
    for(const light of this.classicLights)light.visible=!this.environmentTarget;
    this.updateDomeVisibility();
    this._needsRender=true;
  }
  updateDomeVisibility(){
    this.scene.background=this.view==='3d'&&this.channel==='material'&&this.lightingSettings?.visible?this.environmentTarget?.texture||null:null;
  }
  resize(){
    const w=Math.max(16,this.element.clientWidth),h=Math.max(16,this.element.clientHeight);
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    this.renderer.setSize(w,h,false);
    this._needsRender=true;
    // Preserve a square UV image regardless of viewport aspect ratio.
    const ratio=w/h;
    this.viewQuad.scale.set(ratio>=1?1/ratio:1,ratio>=1?1:ratio,1);
  }
  _animate(){
    if(!this._running)return;
    requestAnimationFrame(()=>this._animate());
    // Avoid competing viewport draws/backpressure while submitting bake batches.
    if(this.baking||this._deferPresentation)return;
    if(!this.screenStrokeActive)this.controls.update();
    // Drawing the same million-triangle mesh 60 times a second is wasted
    // work and can saturate the GPU queue before the next import or bake.
    if(this._needsRender)this._renderView();
  }
  _renderView(){
    if(!this.screenStrokeActive)this.controls.update();
    this._needsRender=false;
    this.renderer.setRenderTarget(null);
    if(this.view==='uv'){
      const layout=this.channel==='uvLayout';
      const map=layout?null:this.getPreviewTexture(),material=this.viewQuad.material;
      if(Boolean(material.map)!==Boolean(map))material.needsUpdate=true;
      material.map=map||null;material.color.set(layout?0x171b22:0xffffff);
      if(this.uvLayoutMesh){
        this.uvLayoutMesh.visible=layout;
        this.uvLayoutMaterial.uniforms.uScale.value.set(this.viewQuad.scale.x*.96,this.viewQuad.scale.y*.96);
      }
      this.renderer.render(this.uvViewScene,this.viewCamera);
    } else this.renderer.render(this.scene,this.camera);
  }
  setGeometry(result,{deferPresentation=false}={}){
    this._deferPresentation=deferPresentation;
    this.endScreenStroke();
    this.weather.reset();
    this._invalidateScreenDepth(true);
    const oldGeometries=new Set([this.model?.geometry,this.mesh?.geometry,this.bakeGeometry]);
    if(this.mesh)this.scene.remove(this.mesh);
    if(this.uvMesh)this.uvScene.remove(this.uvMesh);
    if(this.uvLayoutMesh)this.uvViewScene.remove(this.uvLayoutMesh);
    this.uvLayoutMesh=null;
    for(const g of oldGeometries)g?.dispose();
    this.uvMesh=null;this.bakeGeometry=null;
    this.fillAtlas?.dispose();this.fillAtlas=null;this.fillRegions=null;
    this.regionFillMaterial?.dispose();this.regionFillMaterial=null;
    this.bvh?.dispose();
    this.features?.dispose();this.runoff?.dispose();this.uvSeams?.dispose();
    // Loading a mesh must not spend seconds building baking-only atlases.
    // These are created on demand by bake(), not by the viewport.
    this.features=null;
    this.runoff=null;
    this.uvSeams=null;
    this.bvh=null;
    const geometry=result.geometry;

    this.uvBakeMaterial?.dispose();this.uvBakeMaterial=null;
    this.featureEdgeMaterial?.dispose();this.featureEdgeMaterial=null;
    for(const rt of this.edgeMaps.values())rt.dispose();this.edgeMaps.clear();
    disposeTargets(this.maps);this.maps={};
    disposeTargets(this.composites);this.composites=[];
    disposeTargets(this.padded);this.padded={};
    for(const rt of this.smartMasks.values())rt.dispose();this.smartMasks.clear();
    for(const rt of this.effectMasks.values())rt.dispose();this.effectMasks.clear();this.dirtyEffects.clear();
    for(const rt of this.effectPaintMasks.values())rt.dispose();this.effectPaintMasks.clear();
    for(const rt of this.effectPaintComposites.values())rt.dispose();this.effectPaintComposites.clear();this.dirtyPaintEffects.clear();
    this.brushScratch?.dispose();this.brushScratch=null;
    this._clearPaintHistory();
    this.maskScratch?.dispose();this.maskScratch=null;
    this.seamStitchMaterial?.dispose();this.seamStitchMaterial=null;
    this.seamCopyMaterial?.dispose();this.seamCopyMaterial=null;
    this.seamScratch?.dispose();this.seamScratch=null;
    this.normalResult?.dispose();this.normalResult=null;
    for(const rt of this.paintMasks.values())rt.dispose();
    this.paintMasks.clear();
    this.uvPicker=null;
    // Do not display textures belonging to the previous mesh while this one
    // is waiting for its own mesh-map bake.
    this.previewMaterial.flatShading=!geometry.getAttribute('normal');
    this.previewMaterial.map=null;
    this.previewMaterial.roughnessMap=null;
    this.previewMaterial.metalnessMap=null;
    this.previewMaterial.normalMap=null;this.previewMaterial.aoMap=null;
    this.previewMaterial.color.set(0xffffff);
    this.previewMaterial.roughness=.65;
    this.previewMaterial.metalness=0;
    this.previewMaterial.needsUpdate=true;
    if(this.channelMaterial){this.channelMaterial.map=null;this.channelMaterial.needsUpdate=true;}
    this.model=result;
    if(geometry.getAttribute('uv')){
      this.uvLayoutMesh=new THREE.Mesh(geometry,this.uvLayoutMaterial);
      this.uvLayoutMesh.frustumCulled=false;this.uvLayoutMesh.renderOrder=10;this.uvLayoutMesh.visible=false;
      this.uvViewScene.add(this.uvLayoutMesh);
    }
    // Keep the reference grid BELOW the model instead of cutting through geometry.
    this.grid.position.y=result.geometry.boundingBox.min.y-.05;
    this.mesh=new THREE.Mesh(result.geometry,this.previewMaterial);
    this.mesh.frustumCulled=false;
    this.scene.add(this.mesh);
    if(!result.compact)this._installBakeGeometry(geometry);
    this.dirtyFrom=0;this.dirtyChannels=new Set(CHANNELS);
    this.dirtySmart.clear();
    this.frame();
  }
  _installBakeGeometry(geometry){
    this._invalidateScreenDepth();
    this.bakeGeometry=geometry;
    if(this.uvMesh)this.uvScene.remove(this.uvMesh);
    this.uvMesh=new THREE.Mesh(geometry,null);
    this.uvMesh.frustumCulled=false;
    this.uvScene.add(this.uvMesh);
    this.uvPicker=null;
  }
  frame(){
    if(!this.model)return;
    const sphere=this.model.geometry.boundingSphere;
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).add(new THREE.Vector3(2.4,1.8,3.5).normalize().multiplyScalar(sphere.radius*3.25));
    this.camera.near=.01;this.camera.far=Math.max(100,sphere.radius*12);this.camera.updateProjectionMatrix();this.controls.update();this._needsRender=true;
  }
  _draw(material,destination,geometryScene=null){
    this.renderer.setRenderTarget(destination);
    this.renderer.setClearColor(0x000000,0);
    // WebGLRenderer autoClear clears each render target once; avoid double clears.
    if(geometryScene){
      this.uvMesh.material=material;
      this.renderer.render(geometryScene,this.quadCamera);
    }else{
      this.quad.material=material;
      this.renderer.render(this.quadScene,this.quadCamera);
    }
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x11151c,1);
  }
  _edgeMap(angle=0,interactive=false){
    // Cache a separate exact-distance map for each actual dihedral threshold.
    // The edge-distance field itself is sampled in object space and is UV seam safe.
    const resolution=interactive?Math.min(this.size,512):this.size;
    const threshold=Math.round(Math.min(180,Math.max(0,angle)));
    const key=threshold+':'+resolution;
    if(this.edgeMaps.has(key))return this.edgeMaps.get(key);
    const rt=target(resolution);
    // Evaluate the 3D feature distance at the SAME padded surface/triangle
    // sample used by every generator, rather than a second UV raster pass.
    // The alpha component stores concave ANGLE, never coverage: do not pad
    // this four-channel field with any alpha-dependent texture operation.
    if(!this.featureEdgeMaterial)this.featureEdgeMaterial=shader(quadVert,featureEdgesFrag,{
      uPosition:U(this.maps.position.texture),uTriangleIndex:U(this.maps.triangleIndex.texture),
      uFeatureSegments:U(this.features.texture),uFeatureWidth:U(this.features.width),
      uFeatureSegmentStart:U(this.features.segmentStart),uAngleThreshold:U(threshold)
    });
    this.featureEdgeMaterial.uniforms.uAngleThreshold.value=threshold;
    this._draw(this.featureEdgeMaterial,rt);
    this.edgeMaps.set(key,rt);
    // Bound persistent caches; a draggable angle control must not leak VRAM.
    if(this.edgeMaps.size>12){
      const protectedKey='0:'+this.size;
      const victim=[...this.edgeMaps.keys()].find(k=>k!==key&&k!==protectedKey);
      if(victim){this.edgeMaps.get(victim).dispose();this.edgeMaps.delete(victim);}
    }
    return rt;
  }
  _padBakeMap(source,passes=3){
    // A short nearest-valid expansion is required before half-resolution ray
    // tracing; otherwise missing UV corner samples turn into false occlusion.
    // Preserve RGBA (not just color) so positions/triangle IDs remain valid.
    const width=source.width;
    const scratch=target(width),output=target(width);
    const material=shader(quadVert,padFrag,{
      uTexture:U(source.texture)
    });
    let current=source;
    for(let pass=0;pass<passes;pass++){
      const next=pass%2===0?scratch:output;
      material.uniforms.uTexture.value=current.texture;
      this._draw(material,next);
      current=next;
    }
    material.dispose();
    if(current===scratch)output.dispose();
    else scratch.dispose();
    source.dispose();
    return current;
  }
  // Wait for submitted GPU work without blocking the browser's main thread
  // (never use gl.finish/readPixels to synchronize bake progress).
  async waitForGPU(){
    const gl=this.renderer.getContext();
    if(gl.isContextLost())throw Error('GPU context lost');
    const sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
    if(!sync)throw Error('Could not create GPU completion fence');
    gl.flush();
    const started=performance.now();
    try{
      while(true){
        const result=gl.clientWaitSync(sync,0,0);
        if(result===gl.ALREADY_SIGNALED||result===gl.CONDITION_SATISFIED)return;
        if(result===gl.WAIT_FAILED||gl.isContextLost())throw Error('GPU bake interrupted');
        if(performance.now()-started>120000)throw Error('GPU batch timed out. Try lower resolution or fewer ray samples.');
        await new Promise(resolve=>setTimeout(resolve,8));
      }
    }finally{gl.deleteSync(sync);}
  }
  async presentGeometry(){
    // Force the first geometry upload while the import status is still shown.
    this.baking=true;
    try{this._renderView();await this.waitForGPU();}
    finally{this.baking=false;this._deferPresentation=false;}
  }
  async _bakeRaster(onProgress){
    const bounds=this.model.geometry.boundingBox;
    const size=bounds.getSize(new THREE.Vector3());
    this.uvBakeMaterial=shader(uvVert,uvFrag,{
      uMode:U(0),uMin:U(bounds.min.clone()),uSize:U(size),uUVTexel:U(new THREE.Vector2())
    });
    const steps=MESH_MAPS.length+3;
    for(let i=0;i<MESH_MAPS.length;i++){
      const name=MESH_MAPS[i];
      this.maps[name]=target(this.size);
      this.uvBakeMaterial.uniforms.uMode.value=i;
      // Conservative coverage fills sub-pixel tips only. Draw exact UV
      // triangles over it so expanded triangles never replace a valid
      // surface sample with a neighbouring triangle's position or normal.
      this.uvBakeMaterial.uniforms.uUVTexel.value.set(1/this.size,1/this.size);
      this._draw(this.uvBakeMaterial,this.maps[name],this.uvScene);
      this.uvBakeMaterial.uniforms.uUVTexel.value.set(0,0);
      const oldAutoClear=this.renderer.autoClear;
      try{
        this.renderer.autoClear=false;
        this._draw(this.uvBakeMaterial,this.maps[name],this.uvScene);
      }finally{this.renderer.autoClear=oldAutoClear;}
      if(name!=='opacity')this.maps[name]=this._padBakeMap(this.maps[name],3);
      await this.waitForGPU();
      onProgress('Rasterized '+name+' · '+(i+1)+'/'+steps,(i+1)/steps);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    this.maps.edges=this._edgeMap(0,false);
    await this.waitForGPU();
    onProgress('Measured geometric feature edges',(MESH_MAPS.length+1)/steps);
    // Inspectable/exportable maps are conventional RGBA, separate from the
    // internal distance+angle data (whose alpha channel is NOT coverage).
    const preview=shader(quadVert,featurePreviewFrag,{
      uPosition:U(this.maps.position.texture),uEdges:U(this.maps.edges.texture),uMode:U(0)
    });
    try{
      for(const [i,name] of ['edgeAngles','cavity'].entries()){
        this.maps[name]=target(this.size,THREE.UnsignedByteType);
        preview.uniforms.uMode.value=i;this._draw(preview,this.maps[name]);
        await this.waitForGPU();onProgress('Rasterized '+name,(MESH_MAPS.length+2+i)/steps);
      }
    }finally{preview.dispose();}
  }
  _ensureTangentMap(){
    if(this.maps.tangent||!this.uvBakeMaterial||!this.uvMesh)return;
    const rt=target(this.size),u=this.uvBakeMaterial.uniforms;
    u.uMode.value=10;u.uUVTexel.value.set(1/this.size,1/this.size);
    this._draw(this.uvBakeMaterial,rt,this.uvScene);
    u.uUVTexel.value.set(0,0);
    const old=this.renderer.autoClear;
    try{this.renderer.autoClear=false;this._draw(this.uvBakeMaterial,rt,this.uvScene);}
    finally{this.renderer.autoClear=old;}
    this.maps.tangent=this._padBakeMap(rt,3);
  }
  async _bakeRays(onProgress){
    const nodes=this.bvh.nodes,triangles=this.bvh.triangles;
    const mat=shader(quadVert,rayFrag,{
      uPosition:U(this.maps.position.texture),uNormal:U(this.maps.geometricNormal.texture),
      uNodes:U(nodes.texture),uTriangles:U(triangles.texture),
      uNodesWidth:U(nodes.width),uTrianglesWidth:U(triangles.width),
      uSamples:U(this.sampleCount),uMode:U(0),uDistance:U(this.rayDistance)
    });
    // Ray maps are intentionally half-resolution; smooth sampling reconstructs masks.
    // AO is the most expensive stage, so this reduces ray counts approximately 4x.
    const raySize=Math.max(128,Math.floor(this.size/2));
    // A tile has the same full-map viewport/UV coordinates as the old single
    // draw; scissoring bounds GPU work without changing ray seeds or samples.
    // Wait after each tile so the GPU queue can't starve the UI compositor.
    const tile=this.model.triangleCount>=300000?64:this.sampleCount>=32?128:256;
    const axisTiles=Math.ceil(raySize/tile),tiles=axisTiles*axisTiles;
    const count=3*(tiles+1)+1;let completed=0;
    try{
      for(let i=0;i<3;i++){
        const name=['ao','bentNormal','thickness'][i];
        onProgress('Ray tracing '+name+'…',completed/count);
        this.maps[name]=target(raySize);
        const rt=this.maps[name];
        mat.uniforms.uMode.value=i;
        let tileIndex=0;
        for(let y=0;y<raySize;y+=tile)for(let x=0;x<raySize;x+=tile){
          rt.scissor.set(x,y,Math.min(tile,raySize-x),Math.min(tile,raySize-y));
          rt.scissorTest=true;
          try{this._draw(mat,rt);}
          finally{rt.scissorTest=false;rt.scissor.set(0,0,raySize,raySize);}
          await this.waitForGPU();
          completed++;tileIndex++;
          onProgress('Ray tracing '+name+' · '+tileIndex+'/'+tiles+' tiles',completed/count);
          await new Promise(resolve=>setTimeout(resolve,0));
        }
        this.maps[name]=this._padBakeMap(this.maps[name],4);
        this.maps[name].texture.minFilter=THREE.LinearFilter;
        this.maps[name].texture.magFilter=THREE.LinearFilter;
        await this.waitForGPU();
        onProgress('Padded '+name,++completed/count);
      }
    }finally{mat.dispose();}
    // Stitch AO in its OWN baked source texture, before smart-mask evaluation.
    if(this.seamFixEnabled && this.uvSeams?.stats.directionalLinks)
      this._stitchScalarMap(this.maps.ao,this.maps.ao.width);
    await this.waitForGPU();
    onProgress('Ray maps ready',1);
  }
  async bake(onProgress=()=>{}){
    if(!this.model)throw Error('Load a mesh first');
    if(this.baking)throw Error('A GPU bake is already running');
    this.baking=true;
    let gpuStarted=false;
    try{
      // Triangle IDs are encoded in three exact byte channels. Atlas sizes
      // are otherwise based on actual records and the GPU's texture limits.
      if(this.model.triangleCount>16777216)throw Error('Mesh exceeds the 24-bit triangle ID capacity (16,777,216 triangles).');
      if(!this.bakeGeometry){
        onProgress('Preparing full-resolution bake geometry…',.01);
        const geometry=await expandBakeMesh(this.model,message=>onProgress(message,.02));
        this._installBakeGeometry(geometry);
      }
      const needed=[];
      if(!this.model.analysisReady)needed.push('analysis');
      for(const key of ['features','runoff','uvSeams','bvh'])if(!this[key])needed.push(key);
      // CPU analyses are independent and run in a bounded worker pool. Only
      // complete transferable attributes/atlas buffers cross back to the UI.
      const results=await runBakeAnalysis({...this.model,geometry:this.bakeGeometry},needed,(message,fraction)=>onProgress(message,.05+.5*fraction),{maxTextureSize:this.renderer.capabilities.maxTextureSize});
      for(const key of ['features','runoff','uvSeams','bvh']){
        if(!results[key])continue;
        const atlases=key==='bvh'?[results.bvh.nodes,results.bvh.triangles]:[results[key]];
        for(const atlas of atlases){
          const limit=this.renderer.capabilities.maxTextureSize;
          if(atlas.width>limit||atlas.height>limit)
            throw Error(key+' atlas exceeds the device texture dimensions');
        }
      }
      if(results.analysis){
        const {attributes,...stats}=results.analysis;
        attachAttributes(this.bakeGeometry,attributes);
        Object.assign(this.model,stats,{analysisReady:true});
      }
      for(const key of ['features','runoff','uvSeams'])if(results[key])this[key]=unpackAtlas(results[key]);
      if(results.bvh){
        const {nodes,triangles,...stats}=results.bvh;
        this.bvh={nodes:unpackAtlas(nodes),triangles:unpackAtlas(triangles),...stats,
          dispose(){this.nodes.dispose();this.triangles.dispose();}};
      }
      onProgress('GPU · Preparing UV geometry maps',.55);
      await new Promise(resolve=>setTimeout(resolve,0));
      gpuStarted=true;
      disposeTargets(this.maps);this.maps={};
      for(const rt of this.edgeMaps.values())rt.dispose();this.edgeMaps.clear();
      this.uvBakeMaterial?.dispose();this.uvBakeMaterial=null;
      this.featureEdgeMaterial?.dispose();this.featureEdgeMaterial=null;
      await this._bakeRaster((message,fraction)=>onProgress('GPU · '+message,.55+.15*fraction));
      await this._bakeRays((message,fraction)=>onProgress('GPU · '+message,.70+.22*fraction));
      onProgress('GPU · Building material layers',.92);
      this.dirtyFrom=0;this.dirtyChannels=new Set(CHANNELS);
      this.dirtySmart.clear();
      this._resetMasksForResolution();
      // Share the ordinary composition implementation, but yield between
      // complete layers/final padding passes when baking.
      const steps=this.layers.reduce((count,layer)=>count+Math.max(1,(layer.masks||[layer]).filter(e=>e.enabled!==false).length)+6,6);
      let done=0;
      for(const stage of this._composeSteps()){
        await this.waitForGPU();
        onProgress('GPU · '+stage,.92+.07*Math.min(1,++done/steps));
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      await this.waitForGPU();
      // Authored UVs work directly on the indexed mesh. A missing-UV mesh
      // needs the per-triangle fallback UVs for the textured preview.
      if(this.model.missingUVs&&this.model.compact)this.mesh.geometry=this.bakeGeometry;
      this._needsRender=true;
      onProgress('Mesh maps ready',1);
    }catch(error){
      if(gpuStarted){
        disposeTargets(this.maps);this.maps={};
        for(const rt of this.edgeMaps.values())rt.dispose();this.edgeMaps.clear();
        // Never let paint/composition consume a partially generated map set.
        this._resetMasksForResolution();
        disposeTargets(this.padded);this.padded={};
        this.normalResult?.dispose();this.normalResult=null;
        this._updateMaterial();
      }
      throw error;
    }finally{this.baking=false;this._deferPresentation=false;this._needsRender=true;}
  }
  _mask(layer){
    if(this.paintMasks.has(layer.id))return this.paintMasks.get(layer.id);
    const rt=target(this.size,THREE.UnsignedByteType);
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(0xffffff,1);
    this.renderer.clear(true,true,true);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x11151c,1);
    this.paintMasks.set(layer.id,rt);
    return rt;
  }
  _resetMasksForResolution(){
    for(const rt of this.paintMasks.values())rt.dispose();
    this.paintMasks.clear();
    for(const rt of this.smartMasks.values())rt.dispose();this.smartMasks.clear();
    for(const rt of this.effectMasks.values())rt.dispose();this.effectMasks.clear();this.dirtyEffects.clear();
    this.maskScratch?.dispose();this.maskScratch=null;
    disposeTargets(this.composites);
    this.composites=[];
    this.dirtyChannels=new Set(CHANNELS);
    this.dirtySmart.clear();
  }
  fillMask(layer,value=1){
    const rt=this._mask(layer);
    const v=value>0.5?1:0;
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(new THREE.Color(v,v,v),1);
    this.renderer.clear(true,true,true);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x11151c,1);
    this.markDirty(Math.max(0,this.layers.findIndex(x=>x.id===layer.id)),{smart:false});
  }
  _paintOverride(effect,width,generated){
    const paint=this.effectPaintMasks.get(effect.id);
    if(!paint)return generated;
    let rt=this.effectPaintComposites.get(effect.id);
    if(rt&&rt.width!==width){rt.dispose();rt=null;this.effectPaintComposites.delete(effect.id);}
    if(!rt){rt=target(width);this.effectPaintComposites.set(effect.id,rt);this.dirtyPaintEffects.add(effect.id);}
    if(!this.dirtyPaintEffects.has(effect.id))return rt.texture;
    if(!this.maskPaintMaterial)this.maskPaintMaterial=shader(quadVert,maskPaintFrag,{
      uGenerated:U(generated),uPaintOverride:U(paint.texture)
    });
    this.maskPaintMaterial.uniforms.uGenerated.value=generated;
    this.maskPaintMaterial.uniforms.uPaintOverride.value=paint.texture;
    this._draw(this.maskPaintMaterial,rt);
    rt.texture.minFilter=THREE.LinearFilter;
    rt.texture.magFilter=THREE.LinearFilter;
    this.dirtyPaintEffects.delete(effect.id);
    return rt.texture;
  }
  _renderEffect(layer,effect,bounds,width){
    if(effect.mask===0)return this._paintOverride(effect,width,this.whiteTexture);
    const key=effect.id;
    let rt=this.effectMasks.get(key);
    if(rt && rt.width!==width){rt.dispose();this.effectMasks.delete(key);rt=null;}
    if(!rt){rt=target(width);this.effectMasks.set(key,rt);this.dirtyEffects.add(key);}
    if(!this.dirtyEffects.has(key))return this._paintOverride(effect,width,rt.texture);
    if(!this.smartMaterial){
      const names=['uPosition','uNormal','uEdges','uAO','uThickness','uCurvature','uSignedMeanCurvature','uTriangleIndex','uRunoffSegments','uRunoffWidth',
        'uMask','uInvert','uSeed','uScale','uContrast','uBreakup',
        'uNoiseType','uNoiseDetail','uNoiseWarp','uNoiseMin','uNoiseMax','uLevelMin','uLevelMax',
        'uBreakupHardness','uBreakupPosition','uBreakupWidth','uEdgeDistance',
        'uAngleThreshold','uSoftness','uDensity','uLength','uWidth',
        'uDirection','uGravity','uCavity','uAOProtect','uTopBias',
        'uBreakupScale','uMeanCurvatureRegion','uMeanCurvatureSmoothing','uMeanCurvatureCutoff','uMeanCurvatureIntensity','uMin','uSize'];
      this.smartMaterial=shader(quadVert,smartFrag,Object.fromEntries(names.map(n=>[n,U(null)])));
    }
    const u=this.smartMaterial.uniforms;
    const edgeAware=[1,2,9,10,11].includes(effect.mask);
    const e=edgeAware?this._edgeMap(effect.angleThreshold??20,width<this.size):this.maps.edges;
    const values={
      uPosition:this.maps.position.texture,uNormal:this.maps.geometricNormal.texture,
      uEdges:e.texture,uAO:this.maps.ao.texture,
      uThickness:this.maps.thickness.texture,uCurvature:this.maps.curvature.texture,
      uSignedMeanCurvature:this.maps.signedMeanCurvature.texture,
      uTriangleIndex:this.maps.triangleIndex.texture,
      uRunoffSegments:this.runoff.texture,uRunoffWidth:this.runoff.width,
      uMask:effect.mask,uInvert:effect.maskInvert?1:0,uSeed:effect.seed??layer.seed??0,
      uScale:effect.scale??3,uContrast:effect.contrast??1,uBreakup:effect.breakup??0,
      uNoiseType:effect.noiseType??0,uNoiseDetail:effect.noiseDetail??.5,uNoiseWarp:effect.noiseWarp??.35,
      uNoiseMin:effect.noiseMin??0,uNoiseMax:effect.noiseMax??1,
      uLevelMin:effect.levelMin??0,uLevelMax:effect.levelMax??1,
      uBreakupHardness:effect.breakupHardness??.55,
      uBreakupPosition:effect.breakupPosition??.53,uBreakupWidth:effect.breakupWidth??.60,
      uEdgeDistance:effect.edgeDistance??.035,uAngleThreshold:effect.angleThreshold??180,
      uSoftness:effect.softness??.35,uDensity:effect.density??.36,
      uLength:effect.length??.8,uWidth:effect.width??.035,
      uDirection:effect.direction??35,uGravity:effect.gravity??1,
      uCavity:effect.cavity??.65,uAOProtect:effect.aoProtect??.35,
      uTopBias:effect.topBias??.75,uBreakupScale:effect.breakupScale??1,
      uMeanCurvatureRegion:effect.meanCurvatureRegion??0,
      uMeanCurvatureSmoothing:effect.meanCurvatureSmoothing??.5,
      uMeanCurvatureCutoff:effect.meanCurvatureCutoff??.12,
      uMeanCurvatureIntensity:effect.meanCurvatureIntensity??2,
      uMin:bounds.min,uSize:bounds.getSize(this._boundsSize||(this._boundsSize=new THREE.Vector3()))
    };
    for(const [name,value] of Object.entries(values))u[name].value=value;
    this._draw(this.smartMaterial,rt);
    rt.texture.magFilter=THREE.LinearFilter;
    rt.texture.minFilter=THREE.LinearFilter;
    this.dirtyEffects.delete(key);
    this.dirtyPaintEffects.add(key);
    return this._paintOverride(effect,width,rt.texture);
  }
  _stitchScalarMap(out,width){
    if(!this.seamFixEnabled||!this.uvSeams?.stats.directionalLinks)return;
    if(!this.seamScratch||this.seamScratch.width!==width){
      this.seamScratch?.dispose();this.seamScratch=target(width);
    }
    if(!this.seamStitchMaterial){
      this.seamStitchMaterial=shader(quadVert,seamStitchFrag,{
        uSource:U(out.texture),uPosition:U(this.maps.position.texture),
        uTriangleIndex:U(this.maps.triangleIndex.texture),
        uUVSeams:U(this.uvSeams.texture),
        uAtlasWidth:U(this.uvSeams.width),
        uResolution:U(width),uSeamPixels:U(this.seamFixWidth)
      });
      this.seamCopyMaterial=shader(quadVert,copyFrag,{
        uTexture:U(this.seamScratch.texture),uMode:U(0),
        uMin:U(new THREE.Vector3()),uSize:U(new THREE.Vector3(1,1,1))
      });
    }
    const u=this.seamStitchMaterial.uniforms;
    u.uSource.value=out.texture;
    u.uPosition.value=this.maps.position.texture;
    u.uTriangleIndex.value=this.maps.triangleIndex.texture;
    u.uUVSeams.value=this.uvSeams.texture;
    u.uAtlasWidth.value=this.uvSeams.width;
    u.uResolution.value=width;
    u.uSeamPixels.value=this.seamFixWidth;
    // The first pass never samples its own render target. The second copies
    // the corrected mask back into the per-layer cache, keeping scratch reuse.
    this._draw(this.seamStitchMaterial,this.seamScratch);
    this.seamCopyMaterial.uniforms.uTexture.value=this.seamScratch.texture;
    this._draw(this.seamCopyMaterial,out);
  }
  _stitchSmartMask(out,width){
    this._stitchScalarMap(out,width);
  }
  *_renderSmartMask(layer,bounds){
    // Backward-compatible fallback for projects predating stacked effects.
    const effects=layer.masks||[layer];
    let out=this.smartMasks.get(layer.id);
    // Material-only edits (color/roughness/height) reuse the existing full-res
    // combined smart mask. A temporary low-res preview is only needed when
    // the mask generator itself has actually changed.
    const dirty=this.dirtySmart.has(layer.id);
    const width=this.interactive&&dirty?Math.min(this.size,512):this.size;
    if(out && out.width!==width && !dirty)return out;
    if(out && out.width!==width){out.dispose();this.smartMasks.delete(layer.id);out=null;}
    if(!out){out=target(width);this.smartMasks.set(layer.id,out);this.dirtySmart.add(layer.id);}
    if(!this.dirtySmart.has(layer.id))return out;
    const enabled=effects.filter(e=>e.enabled!==false);
    if(!this.maskBlendMaterial)this.maskBlendMaterial=shader(quadVert,maskBlendFrag,{
      uPrevious:U(this.whiteTexture),uEffect:U(this.whiteTexture),
      uMode:U(0),uOpacity:U(1),uLevelMin:U(0),uLevelMax:U(1)
    });
    if(!this.maskScratch || this.maskScratch.width!==width){
      this.maskScratch?.dispose();this.maskScratch=target(width);
    }
    let previous=this.whiteTexture;
    if(!enabled.length){
      const u=this.maskBlendMaterial.uniforms;
      u.uPrevious.value=this.whiteTexture;u.uEffect.value=this.whiteTexture;
      u.uMode.value=0;u.uOpacity.value=1;
      this._draw(this.maskBlendMaterial,out);
      yield 'Initialized mask';
    }
    for(let i=0;i<enabled.length;i++){
      const effect=enabled[i];
      const modifier=isModifier(effect.mask);
      const t=modifier?this.whiteTexture:this._renderEffect(layer,effect,bounds,width);
      const u=this.maskBlendMaterial.uniforms;
      u.uPrevious.value=previous;
      u.uEffect.value=t;
      u.uMode.value=i===0?6:['replace','multiply','add','subtract','max','min','screen','overlay','difference','darken','lighten'].indexOf(effect.combine||'multiply');
      u.uMode.value=modifier?12:Math.max(0,u.uMode.value);
      u.uLevelMin.value=effect.levelMin??0;u.uLevelMax.value=effect.levelMax??1;
      u.uOpacity.value=effect.opacity??1;
      const dst=i%2===(enabled.length-1)%2?out:this.maskScratch;
      this._draw(this.maskBlendMaterial,dst);
      previous=dst.texture;
      if(modifier){
        // Keep the modifier's cumulative result available for isolated preview.
        let preview=this.effectMasks.get(effect.id);
        if(preview&&preview.width!==width){preview.dispose();preview=null;}
        if(!preview){preview=target(width);this.effectMasks.set(effect.id,preview);}
        u.uMode.value=0;u.uEffect.value=previous;u.uOpacity.value=1;
        this._draw(this.maskBlendMaterial,preview);
        this.dirtyEffects.delete(effect.id);
      }
      yield 'Generated mask '+(i+1)+'/'+enabled.length+' for '+layer.name;
    }
    // Bilinear sampling during the seam pass reconstructs both island sides
    // smoothly, without a nearest-neighbor step at the physical border.
    out.texture.magFilter=THREE.LinearFilter;out.texture.minFilter=THREE.LinearFilter;
    // Exact 3D feature/curvature fields require no UV-island blur. Blending
    // them at UV cuts would itself introduce layout-dependent edge bands.
    // Keep optional smoothing for purely ray-derived AO/thickness stacks.
    if(enabled.some(effect=>effect.mask===3||effect.mask===6)&&
       enabled.every(effect=>[0,3,6,20].includes(effect.mask))){
      this._stitchSmartMask(out,width);
      yield 'Stitched ray-derived mask seams';
    }
    this.dirtySmart.delete(layer.id);
    return out;
  }
  markDirty(index=0,{smart=true,channel=null,maskId=null,effectChanged=true}={}){
    this.dirtyFrom=Math.min(this.dirtyFrom,Math.max(0,index));
    if(channel&&CHANNELS.includes(channel))this.dirtyChannels.add(channel);
    else CHANNELS.forEach(name=>this.dirtyChannels.add(name));
    if(smart&&this.layers[index]){
      const layer=this.layers[index];
      this.dirtySmart.add(layer.id);
      if(effectChanged){
        const effects=layer.masks||[layer];
        for(const effect of effects)if(maskId===null||maskId===effect.id)this.dirtyEffects.add(effect.id);
      }
    }
  }
  compose(layers=this.layers,interactive=false,liveWeather=false){
    for(const _ of this._composeSteps(layers,interactive,liveWeather)){} // interactive path stays synchronous
  }
  *_composeSteps(layers=this.layers,interactive=false,liveWeather=false){
    this.layers=layers;
    this.interactive=interactive;
    if(!this.maps.position)return;
    // Rebuild any temporary half/quarter-size masks before final-quality output.
    if(!interactive)for(const [id,rt] of this.smartMasks){
      if(rt.width!==this.size){
        const index=layers.findIndex(l=>l.id===id);
        if(index>=0)this.markDirty(index,{smart:true});
      }
    }
    // Optional authored channels are allocated only while a texture set uses
    // them. Ordinary paint stacks keep their original four-channel footprint.
    const enabled=new Set(CHANNELS.slice(0,4));
    for(const layer of layers){
      const images=this.imageTextures.get(layer.id);
      if(images?.normal)enabled.add('normalDetail');
      if(images?.materialAO)enabled.add('materialAO');
      if(images?.normal&&layer.projection==='triplanar')this._ensureTangentMap();
    }
    for(const name of OPTIONAL_CHANNELS){
      if(!enabled.has(name)){
        for(const entry of this.composites){entry[name]?.dispose();delete entry[name];}
        this.padded[name]?.dispose();delete this.padded[name];this.dirtyChannels.delete(name);
      }else if(!this.composites[0]?.[name]){
        this.dirtyFrom=0;this.dirtyChannels.add(name);
      }
    }
    let start=Math.min(this.dirtyFrom,this.composites.length);
    const geometryBounds=this.model.geometry.boundingBox;
    const uniforms={
      uSubstrate:U(this.whiteTexture),uSubstrateMode:U(0),
      uDeposits:U(this.whiteTexture),uHasDeposits:U(0),uRustSaturation:U(.46),uNoiseSize:U(1),
      uRelief:U(1),uWeather:U(-1),uDamage:U(this.whiteTexture),uClimate:U(this.whiteTexture),
      uPrevious:U(null),uPosition:U(this.maps.position.texture),
      uNormal:U(this.maps.worldNormal.texture),uSmartMask:U(this.whiteTexture),
      uPaint:U(null),uImage:U(this.whiteTexture),uHasImage:U(0),
      uTangent:U(this.whiteTexture),uComponent:U(0),uTexturesOnly:U(0),uNormalStrength:U(1),uNormalFlip:U(0),
      uMode:U(0),uHasPrevious:U(0),uProjection:U(1),uBlendMode:U(0),
      uColor:U(new THREE.Color()),uRoughness:U(.6),uMetallic:U(0),
      uHeight:U(0),uOpacity:U(1),uScale:U(1),uSeed:U(0),uStrength:U(.3)
    };
    if(!this.layerMaterial)this.layerMaterial=shader(quadVert,weatherShader(layerFrag),uniforms);
    const mat=this.layerMaterial;
    // Update cached uniforms directly; do not mutate temporary objects.
    const live=mat.uniforms;
    live.uPosition.value=this.maps.position.texture;
    live.uNormal.value=this.maps.worldNormal.texture;
    live.uTangent.value=this.maps.tangent?.texture||this.whiteTexture;
    const channelSet=this.dirtyChannels;
    // During scrubbing, refresh only one visible channel; defer the rest.
    // At 2K this avoids three-quarters of the expensive full-screen blends.
    const viewChannel=this.channel==='normal'?'normalDetail':this.channel;
    const priority=viewChannel!=='material'&&channelSet.has(viewChannel)
      ?viewChannel:(channelSet.has('baseColor')?'baseColor':channelSet.values().next().value);
    const activeChannels=liveWeather?channelSet:interactive&&this.channel==='smartMask'
      ?new Set():interactive&&channelSet.size>1?new Set(priority?[priority]:[]):channelSet;
    // Compose only dirty layers AND material channels; previous outputs remain cached.
    for(let i=start;i<layers.length;i++){
      const layer=layers[i];
      if(!this.composites[i])this.composites[i]={};
      // Evaluate expensive geometry, weathering and scratch generator ONCE per layer.
      // Four PBR channels reuse this cached GPU smart mask.
      const smart=yield* this._renderSmartMask(layer,geometryBounds);
      live.uSmartMask.value=smart.texture;
      const weather=layer.weather?.enabled&&this.weather.states.get(layer.id);
      // A transparent weather pass sees the painted stack as its input.
      // Resolve the nearest full metallic base separately for broken coating.
      let substrate=i-1;
      if(weather&&layer.weather.profile===0){
        while(substrate>=0){
          const base=layers[substrate];
          if(base.visible&&base.opacity>0&&(base.metallic>.55||base.textureMaps?.metalness)&&
             !base.masks?.some(m=>m.enabled!==false&&m.mask))break;
          substrate--;
        }
      }
      live.uSubstrateMode.value=substrate>=0?1:0;
      live.uHasDeposits.value=weather?.deposits?1:0;
      live.uDeposits.value=weather?.deposits?.texture||this.whiteTexture;
      live.uNoiseSize.value=layer.weather?.noiseSize??1;
      live.uRustSaturation.value=layer.weather?.saturation??.46;
      live.uRelief.value=layer.weather?.relief??1;
      live.uPosition.value=weather?this.weather.positions():this.maps.position.texture;
      live.uWeather.value=weather?layer.weather.profile:-1;
      live.uDamage.value=weather?weather.damage.texture:this.whiteTexture;
      live.uClimate.value=weather?weather.climate.texture:this.whiteTexture;
      for(let channel=0;channel<CHANNELS.length;channel++){
        const name=CHANNELS[channel];
        if(!enabled.has(name))continue;
        if(!activeChannels.has(name) && this.composites[i][name])continue;
        if(!this.composites[i][name])this.composites[i][name]=target(this.size,OPTIONAL_CHANNELS.includes(name)?THREE.UnsignedByteType:THREE.HalfFloatType,THREE.LinearFilter);
        const previous=i>0?this.composites[i-1][name]?.texture:null;
        if(!layer.visible && previous){
          // Hidden layers still get a cache copy, so later dependencies remain stable.
          const copy=shader(quadVert,copyFrag,{uTexture:U(previous),uMode:U(0)});
          this._draw(copy,this.composites[i][name]);copy.dispose();
          yield 'Copied '+name+' for layer '+(i+1);
          continue;
        }
        live.uSubstrate.value=this.composites[substrate]?.[name]?.texture||this.whiteTexture;
        live.uPrevious.value=previous;
        live.uHasPrevious.value=previous?1:0;
        live.uPaint.value=layer.paintMaskEnabled===false?this.whiteTexture:this._mask(layer).texture;
        const img=this.imageTextures.get(layer.id)?.[textureSlot(name)];
        live.uImage.value=img?.texture||this.whiteTexture;
        live.uHasImage.value=img?1:0;
        live.uComponent.value=textureComponentIndex(img?.component);
        live.uTexturesOnly.value=layer.texturesOnly?1:0;
        live.uNormalStrength.value=layer.normalStrength??1;
        live.uNormalFlip.value=layer.normalYFlip?1:0;
        live.uMode.value=channel;
        live.uProjection.value=layer.projection==='triplanar'?1:0;
        live.uBlendMode.value=Math.max(0,BLEND_MODES.indexOf(layer.blendMode||'normal'));
        live.uColor.value.set(layer.color);
        live.uRoughness.value=layer.roughness;
        live.uMetallic.value=layer.metallic;
        live.uHeight.value=layer.height;
        live.uOpacity.value=layer.visible?layer.opacity:0;
        live.uScale.value=layer.scale;
        live.uSeed.value=layer.seed;
        live.uStrength.value=layer.variation;
        this._draw(mat,this.composites[i][name]);
        yield 'Composited '+name+' for layer '+(i+1);
      }
      yield 'Composited layer '+(i+1)+'/'+layers.length;
    }
    for(let i=layers.length;i<this.composites.length;i++)disposeTargets(this.composites[i]);
    this.composites.length=layers.length;
    const active=new Set(layers.map(l=>l.id));
    for(const [id,rt] of this.smartMasks)if(!active.has(id)){rt.dispose();this.smartMasks.delete(id);}
    const masksActive=new Set(layers.flatMap(layer=>(layer.masks||[layer]).map(effect=>effect.id)));
    for(const [id,rt] of this.effectMasks)if(!masksActive.has(id)){rt.dispose();this.effectMasks.delete(id);this.dirtyEffects.delete(id);}
    for(const [id,rt] of this.paintMasks)if(!active.has(id)){rt.dispose();this.paintMasks.delete(id);}
    for(const [id,rt] of this.effectPaintMasks)if(!masksActive.has(id)){
      rt.dispose();this.effectPaintMasks.delete(id);this.dirtyPaintEffects.delete(id);
    }
    for(const [id,rt] of this.effectPaintComposites)if(!masksActive.has(id)){rt.dispose();this.effectPaintComposites.delete(id);}
    if(!layers.length){
      disposeTargets(this.padded);this.padded={};this.normalResult?.dispose();this.normalResult=null;
      this.dirtyFrom=0;this.dirtyChannels.clear();this._updateMaterial();return;
    }
    if(interactive){
      for(const name of activeChannels)this.dirtyChannels.delete(name);
      this.dirtyFrom=this.dirtyChannels.size?start:layers.length;
      // Only the changed material channels are recomposited while a slider is dragged.
      // Defer 20 expensive dilation passes and height-to-normal until interaction stops.
      if(activeChannels.has('normalDetail')||activeChannels.has('height'))this._bakeNormalFromHeight();
      this._updateMaterial();
      return;
    }
    this.dirtyFrom=layers.length;
    this.dirtyChannels.clear();
    this._padFinal('height',this.composites.at(-1)?.height);
    yield 'Padded height';
    this._bakeNormalFromHeight();
    yield 'Generated normal map';
    for(const name of ['baseColor','roughness','metalness',...(enabled.has('materialAO')?['materialAO']:[])]){
      this._padFinal(name,this.composites.at(-1)?.[name]);
      yield 'Padded '+name;
    }
    this._padFinal('normal',this.normalResult);
    yield 'Padded normal map';
    this._updateMaterial();
  }
  _padFinal(name,source){
    if(!source)return;
    if(this.padded[name] && this.padded[name].width!==this.size){this.padded[name].dispose();this.padded[name]=null;}
    if(!this.padded[name]){
      // Set sampling before the first framebuffer allocation. Only the final
      // material is minified on the mesh, never the numerical simulation.
      const rt=this.padded[name]=target(this.size,THREE.HalfFloatType,THREE.LinearFilter);
      if(name!=='height'){
        rt.texture.minFilter=THREE.LinearMipmapLinearFilter;
        rt.texture.generateMipmaps=true;
        rt.texture.anisotropy=Math.min(4,this.renderer.capabilities.getMaxAnisotropy()||1);
      }
    }
    if(!this.padScratch || this.padScratch.width!==this.size){this.padScratch?.dispose();this.padScratch=target(this.size);}
    const mat=shader(quadVert,padFrag,{uTexture:U(source.texture)});
    let current=source;
    for(let pass=0;pass<4;pass++){
      const output=pass%2===0?this.padScratch:this.padded[name];
      mat.uniforms.uTexture.value=current.texture;
      this._draw(mat,output);
      current=output;
    }
    mat.dispose();
  }
  _bakeNormalFromHeight(){
    if(this.normalResult && this.normalResult.width!==this.size){this.normalResult.dispose();this.normalResult=null;}
    if(!this.normalResult)this.normalResult=target(this.size,THREE.HalfFloatType,THREE.LinearFilter);
    const last=this.composites.at(-1);
    const mat=shader(quadVert,normalFrag,{
      uHeight:U((this.interactive?null:this.padded.height?.texture)||last?.height?.texture||this.maps.elevation.texture),
      uNormalDetail:U(last?.normalDetail?.texture||this.whiteTexture),uHasNormalDetail:U(last?.normalDetail?1:0),
      uCoverage:U(this.maps.position.texture),
      uTexel:U(new THREE.Vector2(1/this.size,1/this.size)),
      uStrength:U(8)
    });
    this._draw(mat,this.normalResult);mat.dispose();
  }
  _updateMaterial(){
    this._needsRender=true;
    const last=this.composites.at(-1);
    const oldFlags=[!!this.previewMaterial.map,!!this.previewMaterial.roughnessMap,
      !!this.previewMaterial.metalnessMap,!!this.previewMaterial.normalMap,!!this.previewMaterial.aoMap];
    this.previewMaterial.map=(this.interactive?null:this.padded.baseColor?.texture)||last?.baseColor?.texture||null;
    this.previewMaterial.roughnessMap=(this.interactive?null:this.padded.roughness?.texture)||last?.roughness?.texture||null;
    this.previewMaterial.metalnessMap=(this.interactive?null:this.padded.metalness?.texture)||last?.metalness?.texture||null;
    this.previewMaterial.normalMap=(this.interactive?null:this.padded.normal?.texture)||this.normalResult?.texture||null;
    this.previewMaterial.aoMap=(this.interactive?null:this.padded.materialAO?.texture)||last?.materialAO?.texture||null;
    this.previewMaterial.color.set(0xffffff);
    this.previewMaterial.roughness=1;
    this.previewMaterial.metalness=last?1:0;
    const newFlags=[!!this.previewMaterial.map,!!this.previewMaterial.roughnessMap,
      !!this.previewMaterial.metalnessMap,!!this.previewMaterial.normalMap,!!this.previewMaterial.aoMap];
    if(oldFlags.some((flag,i)=>flag!==newFlags[i]))this.previewMaterial.needsUpdate=true;
  }
  getPreviewTexture(){
    const last=this.composites.at(-1);
    const weather=this.weather.states.get(this.selectedLayerId);
    const outputs={
      damage:weather?.damage.texture,climate:weather?.climate.texture,
      material:(this.interactive?null:this.padded.baseColor?.texture)||last?.baseColor?.texture,
      baseColor:(this.interactive?null:this.padded.baseColor?.texture)||last?.baseColor?.texture,
      roughness:(this.interactive?null:this.padded.roughness?.texture)||last?.roughness?.texture,
      metalness:(this.interactive?null:this.padded.metalness?.texture)||last?.metalness?.texture,
      height:(this.interactive?null:this.padded.height?.texture)||last?.height?.texture,
      normal:(this.interactive?null:this.padded.normal?.texture)||this.normalResult?.texture,
      materialAO:(this.interactive?null:this.padded.materialAO?.texture)||last?.materialAO?.texture,
      ao:this.maps.ao?.texture,curvature:this.maps.curvature?.texture,
      edgeAngles:this.maps.edgeAngles?.texture,cavity:this.maps.cavity?.texture,
      signedMeanCurvature:this.maps.signedMeanCurvature?.texture,
      thickness:this.maps.thickness?.texture,position:this.maps.position?.texture,
      id:this.maps.id?.texture,worldNormal:this.maps.worldNormal?.texture,
      elevation:this.maps.elevation?.texture,opacity:this.maps.opacity?.texture,
      paintMask:this.paintMasks.get(this.selectedLayerId)?.texture,
      smartMask:this.smartMasks.get(this.selectedLayerId)?.texture,
      selectedEffect:this.effectPaintComposites.get(this.selectedMaskId)?.texture||this.effectMasks.get(this.selectedMaskId)?.texture,
      bentNormal:this.maps.bentNormal?.texture
    };
    return outputs[this.channel]||null;
  }
  selectView(view,channel){
    this._needsRender=true;
    this.view=view;
    this.channel=channel;this.updateDomeVisibility();
    this.controls.enabled=view==='3d';
    if(view==='3d' && this.mesh){
      if(channel==='material')this.mesh.material=this.previewMaterial;
      else{
        if(!this.channelMaterial)this.channelMaterial=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,toneMapped:false});
        const next=this.getPreviewTexture();
        if(Boolean(this.channelMaterial.map)!==Boolean(next))this.channelMaterial.needsUpdate=true;
        this.channelMaterial.map=next;
        this.mesh.material=this.channelMaterial;
      }
    }
  }
  pick(clientX,clientY){
    if(!this.mesh || this.view!=='3d')return null;
    const rect=this.renderer.domElement.getBoundingClientRect();
    const coords=new THREE.Vector2((clientX-rect.left)/rect.width*2-1,-(clientY-rect.top)/rect.height*2+1);
    this.raycaster.setFromCamera(coords,this.camera);
    const hit=this.raycaster.intersectObject(this.mesh,false)[0];
    if(!hit)return null;
    return {point:hit.point.clone(),normal:hit.face.normal.clone(),uv:hit.uv?.clone(),triangle:hit.faceIndex};
  }
  sampleBaseColor(uv){
    const rt=this.composites.at(-1)?.baseColor;
    if(!uv||!rt)return null;
    const pixels=new Uint16Array(4);
    const x=Math.max(0,Math.min(rt.width-1,Math.floor(uv.x*rt.width)));
    const y=Math.max(0,Math.min(rt.height-1,Math.floor(uv.y*rt.height)));
    this.renderer.readRenderTargetPixels(rt,x,y,1,1,pixels);
    const [r,g,b]=Array.from(pixels,THREE.DataUtils.fromHalfFloat);
    return '#'+new THREE.Color(r,g,b).getHexString(THREE.SRGBColorSpace);
  }
  _effectPaintMask(id){
    if(this.effectPaintMasks.has(id))return this.effectPaintMasks.get(id);
    const rt=target(this.size,THREE.UnsignedByteType);
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(0x000000,0);
    this.renderer.clear(true,true,true);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x11151c,1);
    rt.texture.minFilter=THREE.LinearFilter;rt.texture.magFilter=THREE.LinearFilter;
    this.effectPaintMasks.set(id,rt);
    return rt;
  }
  _clearPaintHistory(){
    for(const h of [...this.paintUndo,...this.paintRedo])h.rt.dispose();
    this.paintUndo.length=0;this.paintRedo.length=0;
  }
  _prunePaintHistory(predicate){
    for(const entries of [this.paintUndo,this.paintRedo]){
      for(let i=entries.length-1;i>=0;i--)if(predicate(entries[i]))entries.splice(i,1)[0].rt.dispose();
    }
  }
  _removeTarget(store,id){store.get(id)?.dispose();store.delete(id);}
  removeMaskPaint(layer,maskId){
    this._removeTarget(this.effectPaintMasks,maskId);
    this._removeTarget(this.effectPaintComposites,maskId);
    this.dirtyPaintEffects.delete(maskId);
    this._prunePaintHistory(h=>h.layerId===layer.id&&h.maskId===maskId);
    this.markDirty(this.layers.indexOf(layer),{smart:true,maskId,effectChanged:false});
  }
  removeGenerator(layer,maskId){
    this.removeMaskPaint(layer,maskId);
    this._removeTarget(this.effectMasks,maskId);this.dirtyEffects.delete(maskId);
  }
  removeLayerPaint(layer){
    layer.paintMaskEnabled=false;
    this._removeTarget(this.paintMasks,layer.id);
    this._prunePaintHistory(h=>h.layerId===layer.id&&!h.maskId);
  }
  removeLayerResources(layer){
    this.weather.clear(layer.id);
    this.removeLayerPaint(layer);
    for(const effect of layer.masks||[])this.removeGenerator(layer,effect.id);
    this._removeTarget(this.smartMasks,layer.id);this.dirtySmart.delete(layer.id);
    this._disposeLayerImages(layer.id);
    this._prunePaintHistory(h=>h.layerId===layer.id);
  }
  _copyTarget(source){
    const dest=target(this.size,THREE.UnsignedByteType);
    const mat=shader(quadVert,copyFrag,{uTexture:U(source.texture),uMode:U(0)});
    this._draw(mat,dest);mat.dispose();
    return dest;
  }
  beginPaintStroke(layer,maskId=null){
    if(!layer||!this.maps.position)return;
    const source=maskId?this._effectPaintMask(maskId):this._mask(layer);
    this.paintUndo.push({layerId:layer.id,maskId,rt:this._copyTarget(source)});
    while(this.paintUndo.length>6)this.paintUndo.shift().rt.dispose();
    for(const entry of this.paintRedo)entry.rt.dispose();
    this.paintRedo.length=0;
  }
  _restorePaintEntry(entry,destination){
    const map=entry.maskId?this.effectPaintMasks:this.paintMasks;
    const previous=map.get(entry.maskId||entry.layerId);
    map.set(entry.maskId||entry.layerId,entry.rt);
    if(previous)destination.push({...entry,rt:previous});
    const index=this.layers.findIndex(l=>l.id===entry.layerId);
    if(entry.maskId)this.dirtyPaintEffects.add(entry.maskId);
    this.markDirty(Math.max(0,index),{smart:!!entry.maskId,maskId:entry.maskId,effectChanged:false});
  }
  undoPaint(){
    const entry=this.paintUndo.pop();if(!entry)return false;
    this._restorePaintEntry(entry,this.paintRedo);return true;
  }
  redoPaint(){
    const entry=this.paintRedo.pop();if(!entry)return false;
    this._restorePaintEntry(entry,this.paintUndo);return true;
  }
  duplicateLayerPaint(sourceLayer,newLayer){
    this.weather.duplicate(sourceLayer.id,newLayer.id);
    const src=this.paintMasks.get(sourceLayer.id);
    if(src&&sourceLayer.paintMaskEnabled!==false)this.paintMasks.set(newLayer.id,this._copyTarget(src));
    for(let i=0;i<sourceLayer.masks.length;i++){
      const effect=sourceLayer.masks[i],next=newLayer.masks[i];
      if(!next)continue;
      const painted=this.effectPaintMasks.get(effect.id);
      if(painted){
        this.effectPaintMasks.set(next.id,this._copyTarget(painted));
        this.dirtyPaintEffects.add(next.id);
      }
    }
  }
  clearEffectPaint(layer,maskId,value=null){
    const existing=this.effectPaintMasks.get(maskId);
    if(existing){existing.dispose();this.effectPaintMasks.delete(maskId);}
    if(value!==null){
      const rt=this._effectPaintMask(maskId);
      this.renderer.setRenderTarget(rt);
      this.renderer.setClearColor(new THREE.Color(value,value,value),1);
      this.renderer.clear(true,true,true);
      this.renderer.setRenderTarget(null);
      this.renderer.setClearColor(0x11151c,1);
    }
    this.dirtyPaintEffects.add(maskId);
    this.markDirty(Math.max(0,this.layers.indexOf(layer)),{smart:true,maskId,effectChanged:false});
  }
  pickUV(clientX,clientY){
    if(this.view!=='uv'||!this.bakeGeometry||!this.maps.position)return null;
    if(!this.uvPicker)this.uvPicker=buildUVPicker(this.bakeGeometry);
    const rect=this.renderer.domElement.getBoundingClientRect();
    const nx=(clientX-rect.left)/rect.width*2-1;
    const ny=1-(clientY-rect.top)/rect.height*2;
    const u=(nx/this.viewQuad.scale.x+1)*.5;
    const v=(ny/this.viewQuad.scale.y+1)*.5;
    return this.uvPicker.pick(u,v);
  }
  async prepareFillRegions(onProgress){
    if(this.fillRegions)return;
    this.fillRegions=await prepareFillTopology(this.bakeGeometry,onProgress);
    // Rebuild an existing polygon-only atlas once the full topology is known.
    this.fillAtlas?.dispose();this.fillAtlas=null;
  }
  _fillAtlas(){
    if(!this.fillAtlas){
      const count=this.model.triangleCount,polygons=this.model.polygonIds,groups=this.fillRegions;
      const atlas=floatAtlas(count,this.renderer.capabilities.maxTextureSize);
      const data=atlas.texture.image.data;
      for(let t=0;t<count;t++){
        const i=t*4;
        data[i]=polygons?.[t]??t;data[i+1]=groups?.mesh[t]??t;data[i+2]=groups?.uv[t]??t;
      }
      this.fillAtlas=atlas;
    }
    return this.fillAtlas;
  }
  fillRegion(layer,triangle,mode,value=1,maskId=null){
    if(!this.maps.triangleIndex||!Number.isInteger(triangle)||triangle<0||triangle>=this.model.triangleCount)return false;
    const modes=['triangle','polygon','mesh','uv'];
    let kind=modes.indexOf(mode);
    if(kind<0)return false;
    if(kind===1&&!this.model.polygonIds)kind=0;
    if(kind>=2&&!this.fillRegions)throw Error('Fill regions have not been prepared');
    const atlas=kind?this._fillAtlas():null;
    const selected=kind===1?this.model.polygonIds[triangle]:kind===2?this.fillRegions.mesh[triangle]:kind===3?this.fillRegions.uv[triangle]:triangle;
    this.beginPaintStroke(layer,maskId);
    const map=maskId?this.effectPaintMasks:this.paintMasks,id=maskId||layer.id;
    const source=maskId?this._effectPaintMask(maskId):this._mask(layer);
    if(!this.brushScratch||this.brushScratch.width!==this.size){
      this.brushScratch?.dispose();this.brushScratch=target(this.size,THREE.UnsignedByteType);
    }
    if(!this.regionFillMaterial)this.regionFillMaterial=shader(quadVert,regionFillFrag,{
      uPrevious:U(null),uTriangleIndex:U(null),uRegions:U(null),
      uMode:U(0),uSelected:U(0),uValue:U(1)
    });
    const u=this.regionFillMaterial.uniforms;
    u.uPrevious.value=source.texture;u.uTriangleIndex.value=this.maps.triangleIndex.texture;
    u.uRegions.value=atlas?.texture||this.maps.triangleIndex.texture;
    u.uMode.value=kind;u.uSelected.value=selected;u.uValue.value=Math.max(0,Math.min(1,value));
    this._draw(this.regionFillMaterial,this.brushScratch);
    map.set(id,this.brushScratch);this.brushScratch=source;
    if(maskId)this.dirtyPaintEffects.add(maskId);
    this.markDirty(Math.max(0,this.layers.indexOf(layer)),{smart:!!maskId,maskId,effectChanged:false});
    return true;
  }
  _invalidateScreenDepth(dispose=false){
    this.screenDepthKey=null;
    if(this.screenDepthMesh)this.screenDepthScene.remove(this.screenDepthMesh);
    this.screenDepthMesh=null;
    if(dispose){this.screenDepthTarget?.dispose();this.screenDepthTarget=null;}
  }
  beginScreenStroke(){
    // Hold the camera still while pointer samples are interpolated in its
    // screen plane. Alt navigation ends the stroke before moving the camera.
    this.screenStrokeActive=true;
    this.camera.updateMatrixWorld(true);
  }
  endScreenStroke(){this.screenStrokeActive=false;}
  _screenDepth(){
    const camera=this.camera,rect=this.renderer.domElement.getBoundingClientRect();
    camera.updateMatrixWorld(true);
    const size=this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const limit=this.renderer.capabilities.maxTextureSize;
    const scale=Math.min(1,limit/Math.max(1,size.x,size.y));
    const w=Math.max(1,Math.floor(size.x*scale)),h=Math.max(1,Math.floor(size.y*scale));
    if(!this.screenDepthTarget||this.screenDepthTarget.width!==w||this.screenDepthTarget.height!==h){
      this.screenDepthTarget?.dispose();
      this.screenDepthTarget=new THREE.WebGLRenderTarget(w,h,{
        type:THREE.FloatType,format:THREE.RGBAFormat,depthBuffer:true,stencilBuffer:false,
        minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false
      });
      this.screenDepthKey=null;
    }
    const key=[w,h,...camera.matrixWorldInverse.elements,...camera.projectionMatrix.elements].join(',');
    if(!this.screenDepthMesh){
      if(!this.screenDepthMaterial){
        this.screenDepthMaterial=shader(paintDepthVert,paintDepthFrag,{});
        this.screenDepthMaterial.depthTest=true;this.screenDepthMaterial.depthWrite=true;
      }
      this.screenDepthMesh=new THREE.Mesh(this.bakeGeometry,this.screenDepthMaterial);
      this.screenDepthMesh.frustumCulled=false;
      this.screenDepthScene.add(this.screenDepthMesh);
    }
    if(this.screenDepthKey!==key){
      const previous=this.renderer.getRenderTarget(),clear=this.renderer.getClearColor(new THREE.Color()),alpha=this.renderer.getClearAlpha(),auto=this.renderer.autoClear;
      try{
        this.renderer.setRenderTarget(this.screenDepthTarget);
        this.renderer.setClearColor(0x000000,0);this.renderer.autoClear=true;
        this.renderer.render(this.screenDepthScene,camera);
      }finally{
        this.renderer.setRenderTarget(previous);this.renderer.setClearColor(clear,alpha);this.renderer.autoClear=auto;
      }
      this.screenDepthKey=key;
    }
    return {texture:this.screenDepthTarget.texture,width:rect.width,height:rect.height};
  }
  _brushTip(settings){
    const brush=normalizeBrush(settings),key=brushTipKey(brush);
    if(this.brushTipKey!==key||!this.brushTipTexture){
      const data=generateBrushTip(brush);
      if(!this.brushTipTexture){
        this.brushTipTexture=new THREE.DataTexture(data,TIP_SIZE,TIP_SIZE,THREE.RedFormat,THREE.UnsignedByteType);
        this.brushTipTexture.minFilter=this.brushTipTexture.magFilter=THREE.LinearFilter;
        this.brushTipTexture.generateMipmaps=false;
      }else this.brushTipTexture.image.data=data;
      this.brushTipTexture.needsUpdate=true;this.brushTipKey=key;
    }
    return this.brushTipTexture;
  }
  paint(layer,hit,erase=false,radius=.15,hardness=.55,strength=.7,options={}){
    this.paintDabs(layer,[hit],erase,radius,hardness,strength,options);
  }
  paintDabs(layer,dabs,erase=false,radius=.15,hardness=.55,strength=.7,options={}){
    if(!layer||!dabs?.length||!this.maps.position)return;
    const projection=options.screenProjection&&this.view==='3d'?this._screenDepth():null;
    const tipTexture=this._brushTip(options.brush||{shape:options.shape??0,grain:options.grain??0,hardness});
    const maskId=options.maskId||null;
    const map=maskId?this.effectPaintMasks:this.paintMasks;
    const id=maskId||layer.id;
    const source=maskId?this._effectPaintMask(maskId):this._mask(layer);
    if(!this.brushScratch||this.brushScratch.width!==this.size){
      this.brushScratch?.dispose();this.brushScratch=target(this.size,THREE.UnsignedByteType);
    }
    if(!this.brushMaterial){
      this.brushMaterial=shader(quadVert,brushFrag,{
        uPrevious:U(source.texture),uPosition:U(this.maps.position.texture),
        uNormal:U(this.maps.worldNormal.texture),
        uTriangleIndex:U(this.maps.triangleIndex.texture),uScreenDepth:U(this.whiteTexture),
        uProjectionMode:U(0),uView:U(new THREE.Matrix4()),uProjection:U(new THREE.Matrix4()),
        uScreenSize:U(new THREE.Vector2(1,1)),
        uPoints:U(Array.from({length:16},()=>new THREE.Vector3())),
        uNormals:U(Array.from({length:16},()=>new THREE.Vector3(0,1,0))),
        uPressures:U(new Float32Array(16)),uTipData:U(Array.from({length:16},()=>new THREE.Vector4(1,1,0,1))),uTipTexture:U(tipTexture),uCount:U(0),
        uRadius:U(radius),uHardness:U(hardness),uStrength:U(strength),
        uEditMode:U(0),uValue:U(1)
      });
    }
    const u=this.brushMaterial.uniforms;
    u.uPosition.value=this.maps.position.texture;
    u.uNormal.value=this.maps.worldNormal.texture;
    u.uTriangleIndex.value=this.maps.triangleIndex.texture;
    u.uProjectionMode.value=projection?1:0;
    u.uScreenDepth.value=projection?.texture||this.whiteTexture;
    if(projection){
      u.uView.value.copy(this.camera.matrixWorldInverse);u.uProjection.value.copy(this.camera.projectionMatrix);
      u.uScreenSize.value.set(projection.width,projection.height);
    }
    u.uRadius.value=radius;u.uHardness.value=hardness;u.uStrength.value=strength;
    u.uTipTexture.value=tipTexture;
    u.uEditMode.value=maskId?(options.restore?2:1):0;
    u.uValue.value=erase?0:Math.max(0,Math.min(1,options.value??1));
    let current=source;
    for(let start=0;start<dabs.length;start+=16){
      const chunk=dabs.slice(start,start+16);
      u.uCount.value=chunk.length;
      for(let i=0;i<chunk.length;i++){
        const dab=chunk[i];
        u.uPoints.value[i].copy(dab.point);
        u.uNormals.value[i].copy(dab.normal);
        u.uPressures.value[i]=dab.pressure??1;
        u.uTipData.value[i].fromArray(dab.tip||[1,1,0,1]);
      }
      u.uPrevious.value=current.texture;
      this._draw(this.brushMaterial,this.brushScratch);
      const old=current;
      current=this.brushScratch;
      this.brushScratch=old;
    }
    map.set(id,current);
    if(maskId)this.dirtyPaintEffects.add(maskId);
    this.markDirty(Math.max(0,this.layers.indexOf(layer)),{smart:!!maskId,
      maskId,effectChanged:false});
  }

  async mapPNG(rt,mode=0){
    const tex=rt?.texture;
    if(!tex)throw Error('No texture available. Bake the mesh first.');
    const exportTarget=target(this.size,THREE.UnsignedByteType);
    const bounds=this.model.geometry.boundingBox;
    const mat=shader(quadVert,copyFrag,{uTexture:U(tex),uMode:U(mode),
      uMin:U(bounds.min.clone()),uSize:U(bounds.getSize(new THREE.Vector3()))});
    this._draw(mat,exportTarget);mat.dispose();
    const w=this.size,h=this.size,read=new Uint8Array(w*h*4);
    this.renderer.readRenderTargetPixels(exportTarget,0,0,w,h,read);
    exportTarget.dispose();
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');
    const pixels=ctx.createImageData(w,h);
    // OpenGL readbacks are bottom-up, PNG image rows are top-down.
    for(let y=0;y<h;y++)pixels.data.set(read.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4);
    ctx.putImageData(pixels,0,0);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw Error('PNG encoding failed.');
    return new Uint8Array(await blob.arrayBuffer());
  }
  async exportMaps(){
    if(!this.maps.position)throw Error('Bake maps before exporting');
    const last=this.composites.at(-1);
    const all={
      BaseColor:[this.padded.baseColor||last?.baseColor,1],Roughness:[this.padded.roughness||last?.roughness,2],
      Metallic:[this.padded.metalness||last?.metalness,2],Normal:[this.padded.normal||this.normalResult,0],
      Height:[this.padded.height||last?.height,2],AO:[this.maps.ao,2],MaterialAO:[this.padded.materialAO||last?.materialAO,2],
      EdgeAngles:[this.maps.edgeAngles,0],Cavity:[this.maps.cavity,2],
      Curvature:[this.maps.curvature,2],SignedMeanCurvature:[this.maps.signedMeanCurvature,0],Position:[this.maps.position,3],
      WorldNormal:[this.maps.worldNormal,0],Thickness:[this.maps.thickness,2],
      BentNormal:[this.maps.bentNormal,0],ID:[this.maps.id,0],
      Elevation:[this.maps.elevation,2],Opacity:[this.maps.opacity,2]
    };
    const files={};
    for(const [name,[rt,mode]] of Object.entries(all)){
      if(rt)files[name+'.png']=await this.mapPNG(rt,mode);
    }
    // Export each authored smart mask for use in Unity or external material workflows.
    for(let i=0;i<this.layers.length;i++){
      const layer=this.layers[i];
      const pair=this.weather.states.get(layer.id);
      if(pair&&layer.weather?.enabled){
        const names=['Fatigue','Scratches','Dents','Loss','Moisture','Rust','Dirt','Stains'];
        if(pair.deposits)names.push('Mud','Sand','Organic');
        for(let j=0;j<names.length;j++){
          files['Weather_'+(i+1)+'_'+names[j]+'.png']=await this.mapPNG(j<4?pair.damage:j<8?pair.climate:pair.deposits,4+j%4);
        }
      }
      const mask=this.smartMasks.get(layer.id);
      if(!(layer.masks||[layer]).some(e=>e.mask!==0) || !mask)continue;
      const slug=layer.name.replace(/[^a-z0-9_-]+/gi,'_').slice(0,50)||'Mask';
      files['SmartMask_'+String(i+1).padStart(2,'0')+'_'+slug+'.png']=await this.mapPNG(mask,2);
    }
    return files;
  }
  _disposeLayerImages(id){
    const previous=this.imageTextures.get(id)||{};
    for(const texture of new Set(Object.values(previous).map(e=>e.texture)))texture.dispose();
    this.imageTextures.delete(id);
  }
  async setLayerImage(layer){
    const maps=layerTextureMaps(layer),previous=this.imageTextures.get(layer.id)||{},next={};
    const loaded=new Set(),reuse=[...Object.values(previous)];
    try{
      for(const [key,entry] of Object.entries(maps)){
        const srgb=key==='baseColor';
        let texture=reuse.find(e=>e.data===entry.data&&e.srgb===srgb)?.texture;
        if(!texture){
          texture=await new Promise((resolve,reject)=>new THREE.TextureLoader().load(entry.data,resolve,undefined,reject));
          loaded.add(texture);
          const limit=this.renderer.capabilities.maxTextureSize;
          if(texture.image.width>limit||texture.image.height>limit)throw Error(entry.name+' exceeds GPU texture size ('+limit+'px)');
          texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
          texture.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
          texture.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy());
          texture.needsUpdate=true;
        }
        next[key]={...entry,srgb,texture};reuse.push(next[key]);
      }
    }catch(error){for(const texture of loaded)texture.dispose();throw error instanceof Error?error:Error('Image decoder could not open this texture');}
    const retained=new Set(Object.values(next).map(e=>e.texture));
    for(const texture of new Set(Object.values(previous).map(e=>e.texture)))if(!retained.has(texture))texture.dispose();
    if(Object.keys(next).length)this.imageTextures.set(layer.id,next);else this.imageTextures.delete(layer.id);
    this.markDirty(Math.max(0,this.layers.findIndex(x=>x.id===layer.id)),{smart:false});
  }
  clearLayerImages(){for(const id of this.imageTextures.keys())this._disposeLayerImages(id);}
  async captureProjectCache(onProgress=()=>{}){
    if(!this.maps.position)return null;
    if(this.layers.some(layer=>layer.projection==='triplanar'&&this.imageTextures.get(layer.id)?.normal))this._ensureTangentMap();
    // GPU map data is captured losslessly. All CPU arrays are copies so
    // transferring the snapshot to the compression worker can't detach
    // the live geometry or atlas textures.
    const cache={maps:{},edgeMaps:{},paint:{},effectPaint:{},atlases:{},
      bakeGeometry:this.bakeGeometry!==this.model.geometry?packGeometry(this.bakeGeometry,undefined,true):null};
    const jobs=[];
    cache.weather={};
    for(const [id,pair] of this.weather.states){
      const record=cache.weather[id]={};
      for(const key of Object.keys(pair))jobs.push([record,key,pair[key]]);
    }
    for(const [name,rt] of Object.entries(this.maps))jobs.push([cache.maps,name,rt]);
    for(const [key,rt] of this.edgeMaps)if(rt!==this.maps.edges)jobs.push([cache.edgeMaps,key,rt]);
    for(const [id,rt] of this.paintMasks)jobs.push([cache.paint,id,rt]);
    for(const [id,rt] of this.effectPaintMasks)jobs.push([cache.effectPaint,id,rt]);
    for(const name of ['features','runoff','uvSeams']){
      const {texture,dispose,...meta}=this[name];
      cache.atlases[name]={...meta,data:texture.image.data.slice()};
    }
    await this.waitForGPU();
    let done=0;
    for(const [store,name,rt] of jobs){
      onProgress('Saving map '+name+' · '+(done+1)+'/'+jobs.length,done/jobs.length);
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      const byte=rt.texture.type===THREE.UnsignedByteType;
      const data=byte?new Uint8Array(rt.width*rt.height*4):new Uint16Array(rt.width*rt.height*4);
      this.renderer.readRenderTargetPixels(rt,0,0,rt.width,rt.height,data);
      store[name]={width:rt.width,height:rt.height,type:byte?'byte':'half',linear:rt.texture.minFilter===THREE.LinearFilter,data};
      done++;
    }
    return cache;
  }
  async restoreProjectCache(cache,onProgress=()=>{}){
    // No bake(), analysis worker, UV unwrap, BVH build or raster/ray pass.
    // Upload exact saved data, recreate material composition only.
    this.baking=true;
    const upload=shader(quadVert,
      'precision highp float; precision highp sampler2D; in vec2 vUv; uniform sampler2D uSaved; out vec4 frag; void main(){frag=texelFetch(uSaved,ivec2(gl_FragCoord.xy),0);}',
      {uSaved:U(null)});
    try{
      const limit=this.renderer.capabilities.maxTextureSize;
      for(const a of Object.values(cache.atlases))if(a.width>limit||a.height>limit)throw Error('Saved geometry atlas exceeds this GPU texture size.');
      if(cache.bakeGeometry)this._installBakeGeometry(unpackGeometry(cache.bakeGeometry));
      else if(!this.bakeGeometry)this._installBakeGeometry(this.model.geometry);
      for(const key of ['features','runoff','uvSeams'])this[key]=unpackAtlas(cache.atlases[key]);
      // Keep lazy tangent raster available if the user later adds a new
      // triplanar normal texture. No tangent raster is needed on project load.
      const bounds=this.model.geometry.boundingBox;
      this.uvBakeMaterial=shader(uvVert,uvFrag,{uMode:U(0),uMin:U(bounds.min.clone()),uSize:U(bounds.getSize(new THREE.Vector3())),uUVTexel:U(new THREE.Vector2())});
      const jobs=[];
      for(const [id,record] of Object.entries(cache.weather||{})){
        const pair={};this.weather.states.set(id,pair);
        for(const key of ['damage','climate','deposits'])if(record[key])jobs.push([key,record[key],rt=>pair[key]=rt]);
      }
      for(const [key,c] of Object.entries(cache.maps))jobs.push([key,c,rt=>this.maps[key]=rt]);
      for(const [key,c] of Object.entries(cache.edgeMaps||{}))jobs.push([key,c,rt=>this.edgeMaps.set(key,rt)]);
      for(const [key,c] of Object.entries(cache.paint||{}))jobs.push([key,c,rt=>this.paintMasks.set(key,rt)]);
      for(const [key,c] of Object.entries(cache.effectPaint||{}))jobs.push([key,c,rt=>{this.effectPaintMasks.set(key,rt);this.dirtyPaintEffects.add(key);}]);
      for(let i=0;i<jobs.length;i++){
        const [name,c,store]=jobs[i],type=c.type==='byte'?THREE.UnsignedByteType:THREE.HalfFloatType;
        const src=new THREE.DataTexture(c.data,c.width,c.height,THREE.RGBAFormat,type);
        src.colorSpace=THREE.NoColorSpace;src.minFilter=src.magFilter=THREE.NearestFilter;src.needsUpdate=true;
        const rt=target(c.width,type);
        try{upload.uniforms.uSaved.value=src;this._draw(upload,rt);await this.waitForGPU();}
        catch(e){rt.dispose();throw e;}
        finally{src.dispose();}
        if(c.linear||name==='damage'||name==='climate'||name==='deposits')rt.texture.minFilter=rt.texture.magFilter=THREE.LinearFilter;
        store(rt);onProgress('Restored saved '+name+' · '+(i+1)+'/'+jobs.length,.72*(i+1)/jobs.length);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      this.edgeMaps.set('0:'+this.size,this.maps.edges);
      this.dirtyFrom=0;this.dirtyChannels=new Set(CHANNELS);
      // The baked geometry is the exact expanded UV stream from the saved
      // project, including fallback UVs for meshes imported without them.
      if(this.model.missingUVs&&this.model.compact){
        this.mesh.geometry=this.bakeGeometry;
        if(!this.uvLayoutMesh){
          this.uvLayoutMesh=new THREE.Mesh(this.bakeGeometry,this.uvLayoutMaterial);
          this.uvLayoutMesh.frustumCulled=false;this.uvLayoutMesh.renderOrder=10;this.uvLayoutMesh.visible=false;
          this.uvViewScene.add(this.uvLayoutMesh);
        }
      }
      let done=0,steps=Math.max(1,this.layers.length*10+8);
      for(const stage of this._composeSteps()){
        await this.waitForGPU();onProgress('Compositing saved material · '+stage,.72+.26*Math.min(1,++done/steps));
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      onProgress('Saved mesh maps restored',1);
      this._needsRender=true;
    }catch(error){
      disposeTargets(this.maps);this.maps={};
      for(const rt of this.edgeMaps.values())rt.dispose();this.edgeMaps.clear();
      this._resetMasksForResolution();
      disposeTargets(this.padded);this.padded={};this.normalResult?.dispose();this.normalResult=null;
      this._updateMaterial();
      throw error;
    }finally{upload.dispose();this.baking=false;this._deferPresentation=false;}
  }
  async capturePaintMasks(){
    const masks={};
    for(const [id,rt] of this.paintMasks.entries())masks[id]=Array.from(await this.mapPNG(rt,2));
    // Backward compatible project save: effect IDs are distinct from layer IDs.
    for(const [id,rt] of this.effectPaintMasks.entries())masks[id]=Array.from(await this.mapPNG(rt,0));
    return masks;
  }
  async restorePaintMasks(masks){
    for(const [id,bytes] of Object.entries(masks||{})){
      const layer=this.layers.find(l=>l.id===id&&l.paintMaskEnabled!==false);
      const effectLayer=this.layers.find(l=>(l.masks||[]).some(e=>e.id===id&&!isModifier(e.mask)));
      if(!layer&&!effectLayer)continue;
      const blob=new Blob([new Uint8Array(bytes)],{type:'image/png'});
      // PNG rows are top-down; ImageBitmap ignores WebGL UNPACK_FLIP_Y.
      const bitmap=await createImageBitmap(blob,{imageOrientation:'flipY',premultiplyAlpha:'none',colorSpaceConversion:'none'});
      const tex=new THREE.Texture(bitmap);
      tex.colorSpace=THREE.NoColorSpace;
      tex.needsUpdate=true;
      const rt=target(this.size);
      const mat=shader(quadVert,copyFrag,{uTexture:U(tex),uMode:U(0)});
      this._draw(mat,rt);mat.dispose();tex.dispose();bitmap.close();
      const store=effectLayer?this.effectPaintMasks:this.paintMasks;
      store.get(id)?.dispose();store.set(id,rt);
      if(effectLayer){this.dirtyPaintEffects.add(id);this.dirtySmart.add(effectLayer.id);}
    }
    this.dirtyFrom=0;this.dirtyChannels=new Set(CHANNELS);this.compose();
  }
  setResolution(size){this.size=Math.min(2048,Math.max(256,size|0));}
  dispose(){
    this.weather.reset();this.weather.mat.dispose();this.weather.flow.dispose();
    this._running=false;this._resizer.disconnect();
    disposeTargets(this.maps);disposeTargets(this.composites);disposeTargets(this.padded);
    this.features?.dispose();this.runoff?.dispose();this.uvSeams?.dispose();this.uvBakeMaterial?.dispose();this.featureEdgeMaterial?.dispose();
    this.seamStitchMaterial?.dispose();this.seamCopyMaterial?.dispose();this.seamScratch?.dispose();
    for(const rt of this.edgeMaps.values())if(rt!==this.maps.edges)rt.dispose();this.edgeMaps.clear();
    for(const rt of this.effectMasks.values())rt.dispose();this.effectMasks.clear();
    this.maskScratch?.dispose();this.maskBlendMaterial?.dispose();
    this.smartMaterial?.dispose();this.layerMaterial?.dispose();
    for(const rt of this.smartMasks.values())rt.dispose();this.smartMasks.clear();
    this.padScratch?.dispose();
    this.clearLayerImages();this.whiteTexture.dispose();
    for(const rt of this.paintMasks.values())rt.dispose();
    for(const rt of this.effectPaintMasks.values())rt.dispose();
    for(const rt of this.effectPaintComposites.values())rt.dispose();
    this._clearPaintHistory();this.brushScratch?.dispose();
    this.brushMaterial?.dispose();this.maskPaintMaterial?.dispose();
    this.bvh?.dispose();this.normalResult?.dispose();
    this.uvLayoutMaterial.dispose();
    this.controls.dispose();this.renderer.dispose();
  }
}
