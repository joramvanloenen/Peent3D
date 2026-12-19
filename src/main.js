import {weatherDefaults,weatherSettings} from './weather.js';
import {desktop} from './desktop.js';
import {MASK_TYPES as masks,GRUNGE_TYPES,isOrganicNoise,isNoiseMask,isModifier,LEVELS_MASK} from './mask-types.js';
import {createScrub,icon,initializeWorkspace} from './ui-components.js';
import {html,render,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {ref} from 'lit/directives/ref.js';
import {live} from 'lit/directives/live.js';
import './style.css';
import './workspace.css';
import * as THREE from 'three';
import {zipSync} from 'fflate';
import {PeentGPU} from './gpu.js';
import {createDemoMesh} from './geometry.js';
import {runMeshJob,importMesh,importProject,unwrapMesh,encodeProject} from './worker-client.js';
import {packGeometry} from './mesh-jobs.js';
import {createOperationProgress} from './operation-progress.js';
import {createMaskPresetBrowser,renderPresetThumbnail} from './mask-preset-browser.js';
import {createMaterialBrowser} from './material-browser.js';
import {createColorPicker} from './color-picker.js';
import {spacedDabs,strokePressure,screenBrushHit} from './brush-presets.js';
import {BUILTIN_BRUSHES,normalizeBrush,expandBrushDabs} from './brush-authoring.js';
import {createBrushWorkshop} from './brush-workshop.js';
import {createLightingPanel} from './lighting-panel.js';
import {createTextureSetPanel} from './texture-set-panel.js';
import {TEXTURE_CHANNELS,layerTextureMaps,normalizeTextureMaps} from './texture-sets.js';

const $=id=>document.getElementById(id);
const maskDescription={
 0:'Unmasked material fill. Paint black to hide or white to reveal.',
 1:'Convex shared mesh edges: real face angles and model-space edge distance. No UV-space smearing.',
 2:'Concave edges, from the signed angle between adjoining polygon faces.',
 3:'Ray-baked ambient occlusion collects dirt inside occluded recesses.',
 4:'Soft height gradient toward the top of the asset.',
 5:'Soft height gradient toward the bottom of the asset.',
 6:'Inward ray thickness approximation highlights thin parts.',
 7:'Layered 3D coherent noise suitable for organic wear.',
 8:'Gravity-driven surface stains seeded only at upper mesh edges and ledges, with continuous downhill traces across connected triangles.',
 9:'Surface-following droplets emitted from upper geometry edges, with source beads, realistic taper and gentle capillary drift. No arbitrary mid-wall starts.',
 10:'Patchy, cavity-biased oxidation with secondary leaking and micro-corrosion.',
 11:'Soft upward-facing deposition, reinforced around occluded corners.',
 12:'Sparse, directional, variable-length micro-scratches projected in object space.',
 13:'Cotangent-weighted signed mean curvature on welded 3D vertices. Choose convex, concave, both or signed regions; smoothing is UV-seam independent.',
 14:'Soft, domain-warped 3D fractal clouds for organic stains.',
 15:'Irregular cellular patches with textured interiors.',
 16:'Meandering cellular boundaries for veins, crazing and cracked material.',
 17:'Scattered organic pits and speckles with varied size.',
 18:'Flowing, warped mineral and fibre-like bands.',
 19:'Multiscale ridges and turbulence for weathered surfaces.',
 20:'Remaps the combined coverage of the preceding mask stack. Min becomes black, Max becomes white; opacity blends the adjustment.'
};
const PARAM_DEFAULTS=Object.freeze({
 roughness:.58,metallic:0,height:0,opacity:1,scale:3,variation:.08,
 contrast:1.5,breakup:.12,breakupScale:1,breakupHardness:.58,breakupPosition:.53,breakupWidth:.60,edgeDistance:.038,angleThreshold:180,
 softness:.36,density:.38,length:.85,width:.035,direction:25,
 gravity:1,cavity:.65,aoProtect:.35,topBias:.74,seed:0,
 meanCurvatureRegion:0,meanCurvatureSmoothing:.5,meanCurvatureCutoff:.12,meanCurvatureIntensity:2,
 noiseType:0,noiseDetail:.5,noiseWarp:.35,noiseMin:0,noiseMax:1,levelMin:0,levelMax:1
});
const GENERATOR_DEFAULTS={
 0:{contrast:1,breakup:0},
 1:{edgeDistance:.038,angleThreshold:20,softness:.32,contrast:1.6,breakup:.58,breakupScale:1.8,breakupHardness:.68,breakupPosition:.53,breakupWidth:.63,aoProtect:.30,scale:4.4},
 2:{edgeDistance:.055,angleThreshold:18,softness:.5,contrast:1.4,breakup:.18,scale:3},
 3:{contrast:1.1,breakup:.12,scale:2.7},
 4:{contrast:1.1,breakup:.12,scale:2},
 5:{contrast:1.1,breakup:.12,scale:2},
 6:{contrast:1.2,breakup:.12,scale:3},
 7:{contrast:1.8,breakup:0,scale:2.1},
 8:{angleThreshold:18,contrast:1.25,breakup:0,scale:1.15,density:.48,length:2.3,width:.075,direction:0},
 9:{angleThreshold:18,contrast:1.12,breakup:0,scale:1.25,density:.37,length:2.6,width:.095,direction:0,cavity:.6},
 10:{contrast:1.0,breakup:.14,breakupScale:2.4,scale:3.0,density:.25,length:1.55,width:.095,cavity:.82},
 11:{contrast:1.10,breakup:.14,scale:2.1,topBias:.74,cavity:.32},
 12:{contrast:1.0,breakup:0,scale:1.55,density:.18,length:1.28,width:.040,direction:26},
 13:{angleThreshold:180,contrast:1,breakup:0,meanCurvatureRegion:0,meanCurvatureSmoothing:.5,meanCurvatureCutoff:.12,meanCurvatureIntensity:2},
 14:{contrast:1.35,breakup:0,scale:2.7,noiseWarp:.55,noiseDetail:.5},
 15:{contrast:1.2,breakup:0,scale:3.9,noiseWarp:.35,noiseDetail:.5},
 16:{contrast:1.2,breakup:0,scale:4.7,noiseWarp:.7,noiseDetail:.55},
 17:{contrast:1.4,breakup:0,scale:6.5,noiseWarp:.35,noiseDetail:.65},
 18:{contrast:1.15,breakup:0,scale:3.5,noiseWarp:.7,noiseDetail:.4},
 19:{contrast:1.3,breakup:0,scale:3.2,noiseWarp:.45,noiseDetail:.65},
 20:{contrast:1,breakup:0,levelMin:0,levelMax:1}
};
const presets=[
  {name:'Base iron',color:'#777b7e',roughness:.47,metallic:.93,mask:0,projection:'triplanar',scale:3,variation:.05},
  {name:'Painted coating',color:'#677477',roughness:.53,metallic:.12,mask:0,projection:'triplanar',scale:2,variation:.015},
  {name:'Fine edge wear',color:'#b0a9a1',roughness:.31,metallic:1,mask:1,projection:'triplanar',variation:.04,opacity:.58,...GENERATOR_DEFAULTS[1]},
  {name:'Cavity deposits',color:'#41372e',roughness:.82,metallic:0,mask:3,projection:'triplanar',variation:.04,opacity:.25,...GENERATOR_DEFAULTS[3]},
  {name:'Iron oxidation',color:'#804834',roughness:.86,metallic:.12,mask:10,projection:'triplanar',variation:.14,opacity:.58,...GENERATOR_DEFAULTS[10]},
  {name:'Settled dust',color:'#b8b1a1',roughness:.92,metallic:0,mask:11,projection:'triplanar',variation:.04,opacity:.45,...GENERATOR_DEFAULTS[11]},
  {name:'Surface streaks',color:'#4d4840',roughness:.84,metallic:0,mask:8,projection:'triplanar',variation:.03,opacity:.5,...GENERATOR_DEFAULTS[8]},
  {name:'Gravity leaks',color:'#5b4636',roughness:.8,metallic:0,mask:9,projection:'triplanar',variation:.05,opacity:.68,...GENERATOR_DEFAULTS[9]},
  {name:'Fine scratches',color:'#c0b9b0',roughness:.35,metallic:.9,height:-.028,mask:12,projection:'triplanar',variation:.02,opacity:.54,...GENERATOR_DEFAULTS[12]}
];
let nextId=1,nextMaskId=1;
const MASK_PARAMS=['scale','seed','contrast','breakup','breakupScale','breakupHardness',
 'breakupPosition','breakupWidth','edgeDistance','angleThreshold','softness','density',
 'length','width','direction','gravity','cavity','aoProtect','topBias','maskInvert',
 'meanCurvatureRegion','meanCurvatureSmoothing','meanCurvatureCutoff','meanCurvatureIntensity',
 'noiseType','noiseDetail','noiseWarp','noiseMin','noiseMax','levelMin','levelMax'];
const EDGE_ANGLE_TYPES=new Set([1,2,8,9,10,11]);
const LAYER_BLENDS=[['Normal','normal'],['Multiply','multiply'],['Screen','screen'],
 ['Overlay','overlay'],['Add','add'],['Subtract','subtract'],
 ['Darken','darken'],['Lighten','lighten']];
function createMaskEntry(type=1,partial={},legacy=false){
 const defaults={...PARAM_DEFAULTS,...(GENERATOR_DEFAULTS[type]||{}),
   angleThreshold:EDGE_ANGLE_TYPES.has(type)?20:180};
 const entry={...defaults,mask:type,maskInvert:false,id:'mask-'+nextMaskId++,
   enabled:true,combine:'multiply',opacity:1};
 for(const key of MASK_PARAMS){
   if(partial[key]===undefined)continue;
   // Older single-mask projects had a generic angle threshold (22 degrees).
   // On non-edge generators this was never a meaningful setting; use 180 instead.
   if(legacy&&key==='angleThreshold'&&!EDGE_ANGLE_TYPES.has(type))continue;
   entry[key]=partial[key];
 }
 if(!legacy){
   if(partial.id?.startsWith('mask-'))entry.id=partial.id;
   if(partial.enabled!==undefined)entry.enabled=partial.enabled;
   if(partial.combine)entry.combine=partial.combine;
   if(partial.opacity!==undefined)entry.opacity=partial.opacity;
 }
 return entry;
}
function normalizeLayerMasks(layer,legacy=false){
 layer.masks=Array.isArray(layer.masks)
   ?layer.masks.map(e=>createMaskEntry(Number(e.mask??0),e,false))
   :[createMaskEntry(Number(layer.mask??0),layer,true)];
 return layer.masks;
}
function newLayer(partial={}){
 const mask=Number(partial.mask??0);
 const layer={
  id:'layer-'+nextId++,name:'New material',color:'#888888',
  ...PARAM_DEFAULTS,...(GENERATOR_DEFAULTS[mask]||{}),
  projection:'triplanar',mask,imageData:null,textureMaps:{},texturesOnly:false,normalStrength:1,normalYFlip:false,visible:true,blendMode:'normal',paintMaskEnabled:true,
  seed:Math.random()*100,...partial
 };
 if(layer.weather)layer.weather={...weatherDefaults(layer),...layer.weather};
 layer.textureMaps=normalizeTextureMaps(layer.textureMaps)||{};
 if(Array.isArray(partial.masks))normalizeLayerMasks(layer);
 else {
   const maskParams={...partial};delete maskParams.opacity;
   layer.masks=[createMaskEntry(mask,maskParams,!!partial.id&&partial.id.startsWith('layer-')&&partial.masks===undefined)];
 }
 return layer;
}
let layers=[newLayer(presets[0]),newLayer(presets[1]),newLayer(presets[2]),newLayer(presets[3])];
let selected=layers.at(-1)?.id;
let foregroundColor=layers.at(-1)?.color||'#888888',colorEditTarget='foreground',sampleTarget='foreground';
let selectedMaskId=layers.at(-1)?.masks?.[0]?.id;
let tool='orbit',uvTab=false,painting=false,lastPaintPoint=null;
let propertyContext='material',temporaryOrbit=false,sampleReturnTool='orbit';
let brushValue=1,fillMode='triangle';
const fillModes=[
 ['triangle','Triangle','Fill one mesh triangle'],
 ['polygon','Polygon','Fill the original polygon (triangle for triangulated files)'],
 ['mesh','Mesh','Fill the connected 3D surface, including across UV seams'],
 ['uv','UV chunk','Fill one connected UV island; stop at UV borders']
];
let paintTarget='layer',strokeLayerId=null,strokeMaskId=null,strokeLastHit=null;
let paintQueue=[],paintRAF=0,paintSeed=0,strokeInputRAF=0,pendingStrokeEvent=null;
let brushPreset='soft',brushShape=0,brushRadius=.17,brushHardness=.17,brushStrength=.48;
let screenBrushSize=56,strokeScreen=false;
let brushRecipe=normalizeBrush(BUILTIN_BRUSHES[0]),brushRevision=0,strokeBrush=null,strokeDabIndex=0,strokeRaw=null;
const screenPainting=()=>!uvTab&&brushProjection==='screen';
const strokeRadius=()=>strokeScreen?(strokeBrush?.screenSize??screenBrushSize)*.5:(strokeBrush?.radius??brushRadius);
let brushGrain=0,brushSpacing=.23,brushJitter=0;
const BRUSH_DEFAULTS={brushRadius:.17,brushHardness:.17,brushStrength:.48,
 brushGrain:0,brushSpacing:.23,brushJitter:0};
let scheduled=false,busy=false,settleTimer=null,sliderDragging=0;
const PREVIEW_SETTLE_MS=210;
const channelForField={color:'baseColor',roughness:'roughness',metallic:'metalness',height:'height',normalStrength:'normalDetail',normalYFlip:'normalDetail'};
const materialFields=new Set(['color','roughness','metallic','height','opacity','visible','name','projection','variation','blendMode','paint','scale','normalStrength','normalYFlip','texturesOnly','textureMaps']);
let gpu;
try{
 gpu=new PeentGPU($('viewport'));
 if(!gpu.renderer.capabilities.isWebGL2)throw Error('WebGL2 is required for GPU mesh-map baking.');
 $('gpu-info').textContent='GPU · '+gpu.gpuName;
}catch(error){$('viewport').textContent='GPU initialization failed: '+error.message;throw error;}
gpu.layers=layers;
const lighting=createLightingPanel(gpu);
$('btn-lighting').onclick=()=>{if(!busy){if(painting)stop();lighting.open();}};
const textureSet=createTextureSetPanel({
 onApply:async(target,values)=>{
  if(busy)throw Error('Finish the current operation first.');
  if(target&&!layers.includes(target))throw Error('The original layer no longer exists.');
  const newBase=!!values.textureMaps.baseColor&&!layerTextureMaps(target||{}).baseColor;
  const draft=target?{...target,...values,...(newBase?{color:'#ffffff',variation:0}:{})}
   :newLayer({...values,color:'#ffffff',variation:0,mask:0,height:0});
  // Decode every input before changing the layer stack. Failed or canceled
  // imports preserve the existing images and masks.
  await gpu.setLayerImage(draft);
  let index;
  if(target){Object.assign(target,draft);index=layers.indexOf(target);}
  else{index=layers.findIndex(l=>l.id===selected)+1;layers.splice(index,0,draft);}
  selected=draft.id;selectedMaskId=draft.masks?.[0]?.id;expandedLayers.add(selected);
  propertyContext='material';paintTarget='layer';setTool('orbit',false);
  mark(index,'textureMaps');renderLayers();renderProperties();refreshPreview();
  status('Applied texture set · '+Object.keys(values.textureMaps).length+' maps');
 }
});
$('btn-texture-set').onclick=()=>{if(!busy){if(painting)stop();textureSet.open();}};

const screenProjectionAvailable=gpu.renderer.extensions.has('EXT_color_buffer_float');
let brushProjection=screenProjectionAvailable?'screen':'surface';
const brushWorkshop=createBrushWorkshop({getCurrent:workingBrush,onApply:recipe=>{if(!['paint','erase','restore'].includes(tool))setTool('paint',false);applyBrushRecipe(recipe);},onLibraryChange:()=>{brushRevision++;renderQuickToolbar();},onStatus:status,saveFile:writeFile});
$('btn-brush-library').onclick=()=>{if(!busy){if(painting)stop();brushWorkshop.open();}};
const materialBrowser=createMaterialBrowser({
 starterLayers:presets,
 getLayers:()=>layers,
 getSelectedLayer:()=>currentLayer(),
 makeLayer:partial=>newLayer(partial),
 onApply:async(fresh,mode,recipe)=>{
   if(busy)throw Error('Finish the current operation first.');
   if(mode==='replace'){for(const layer of layers)gpu.removeLayerResources(layer);layers=fresh;}
   else layers.push(...fresh);
   gpu.layers=layers;
   gpu.clearLayerImages();
   for(const layer of layers)if(Object.keys(layerTextureMaps(layer)).length)await gpu.setLayerImage(layer);
   selected=fresh.at(-1)?.id||layers.at(-1)?.id;expandedLayers.add(selected);
   selectedMaskId=currentLayer()?.masks?.[0]?.id;propertyContext='material';paintTarget='layer';setTool('orbit',false);
   gpu.selectedLayerId=selected;
   gpu.dirtyFrom=0;
   for(let i=0;i<layers.length;i++)gpu.markDirty(i);
   renderLayers();renderProperties();
   gpu.compose(layers,false);refreshPreview();
   status((mode==='replace'?'Loaded':'Added')+' material: '+recipe.name);
 },
 onStatus:status
});
$('btn-material-browser').onclick=()=>materialBrowser.open();
const maskPresetBrowser=createMaskPresetBrowser({
 getLayer:()=>currentLayer(),
 getSelectedMaskId:()=>selectedMaskId,
 makeEffect:(mask,options)=>createMaskEntry(mask,options),
 onApply:(layer,effects,mode,preset)=>{
   const index=layers.indexOf(layer);
   if(index<0)return;
   if(mode==='replace'){for(const effect of layer.masks)gpu.removeGenerator(layer,effect.id);layer.masks=effects;}
   else layer.masks.push(...effects);
   selectedMaskId=effects[0]?.id||layer.masks[0]?.id;propertyContext='generator';paintTarget='effect';
   // Existing smart-mask render targets remain valid; replaced ones are
   // discarded by the GPU cache's orphan cleanup during composition.
   mark(index);
   renderLayers();
   renderProperties();
   status((mode==='replace'?'Replaced':'Added')+' smart masks: '+preset.name);
 },
 onStatus:message=>status(message)
});
function status(message){$('status').textContent=message;}
const operation=createOperationProgress($('operation-progress'));
const operationPanels=[document.querySelector('.topbar'),document.querySelector('.workspace'),$('mesh-bake-dialog')];
function beginOperation(name,message){
  busy=true;
  colorPicker.close();
  clearTimeout(settleTimer);
  if(paintRAF)cancelAnimationFrame(paintRAF);
  if(strokeInputRAF)cancelAnimationFrame(strokeInputRAF);strokeInputRAF=0;pendingStrokeEvent=null;
  paintRAF=0;paintQueue=[];painting=false;strokeScreen=false;strokeBrush=null;strokeRaw=null;gpu.endScreenStroke();
  $('brush-cursor').hidden=true;
  for(const panel of operationPanels)panel.inert=true;
  operation.begin(name,message);
  status(message);
}
function reportOperation(message,fraction){
  operation.update(message,fraction);
  status(message);
}
function endOperation(){
  $('operation-cancel').hidden=true;
  operation.end();
  for(const panel of operationPanels)panel.inert=false;
  busy=false;
  renderQuickToolbar();
}
// Give the browser a paint opportunity before geometry upload/shader work.
const paintOpportunity=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
function currentLayer(){return layers.find(l=>l.id===selected);}
function mark(index=0,field=null,maskId=null,effectChanged=true){
 // Only masks or procedural parameters need smart-generator evaluation.
 // A roughness slider must not regenerate edge wear, AO-derived dirt, etc.
 const smart=maskId!==null||field===null||!materialFields.has(field);
 gpu.markDirty(index,{smart,channel:maskId===null?(channelForField[field]||null):null,maskId,effectChanged});
 if(!scheduled){
  scheduled=true;
  requestAnimationFrame(()=>{
   scheduled=false;
   if(busy)return;
   gpu.compose(layers,true);  // fast preview; no 20-pass UV dilation or normal bake
   refreshPreview();
  });
 }
 // Pay the expensive full-quality passes only after scrubbing ends.
 scheduleFinalize();
}
function scheduleFinalize(delay=PREVIEW_SETTLE_MS){
 clearTimeout(settleTimer);
 if(sliderDragging>0)return;
 settleTimer=setTimeout(()=>{
  if(busy)return;
  gpu.compose(layers,false);
  refreshPreview();
 },delay);
}
function refreshPreview(){
 gpu.selectedLayerId=selected;
 gpu.selectedMaskId=selectedMaskId;
 gpu.selectView(uvTab?'uv':'3d',$('channel-view').value);
 $('btn-lighting').disabled=uvTab||$('channel-view').value!=='material';
 gpu.controls.enabled=(tool==='orbit'||temporaryOrbit)&&!uvTab;
}
function button(text,click,className=''){
 const b=document.createElement('button');b.textContent=text;
 if(className)b.className=className;
 b.addEventListener('click',click);return b;
}
const expandedLayers=new Set([selected]);
const layerThumbState=new WeakMap();
let draggedLayer=null;
function selectLayerRow(layer){
 selected=layer.id;selectedMaskId=layer.masks[0]?.id;
 paintTarget='layer';propertyContext=tool==='fill'?'paint':'material';setTool(tool==='fill'?'fill':'orbit',false);gpu.selectedLayerId=selected;
 expandedLayers.add(layer.id);renderLayers();renderProperties();refreshPreview();
}
function addPaintMask(layer){
 layer.paintMaskEnabled=true;expandedLayers.add(layer.id);
 selected=layer.id;paintTarget='layer';propertyContext='paint';setTool(tool==='fill'?'fill':'paint',false);
 mark(layers.indexOf(layer),'paint');renderLayers();renderProperties();refreshPreview();
}
function removePaintMask(layer){
 gpu.removeLayerPaint(layer);
 if(layer.id===selected&&paintTarget==='layer'){propertyContext='material';setTool('orbit',false);}
 mark(layers.indexOf(layer),'paint');renderLayers();renderProperties();refreshPreview();
}
function removeGenerator(layer,mask){
 const at=layer.masks.indexOf(mask);if(at<0)return;
 gpu.removeGenerator(layer,mask.id);layer.masks.splice(at,1);
 if(layer.id===selected&&selectedMaskId===mask.id){
  selectedMaskId=layer.masks[Math.min(at,layer.masks.length-1)]?.id;
  if(!selectedMaskId){paintTarget='layer';propertyContext='material';setTool('orbit',false);}
  else if(isModifier(layer.masks.find(m=>m.id===selectedMaskId)?.mask)){propertyContext='generator';setTool('orbit',false);}
 }
 mark(layers.indexOf(layer),null,null,false);renderLayers();renderProperties();refreshPreview();
}
function removeLayer(layer){
 if(!layer)return;const at=layers.indexOf(layer);if(at<0)return;
 gpu.removeLayerResources(layer);layers.splice(at,1);expandedLayers.delete(layer.id);
 if(selected===layer.id){
  selected=layers[Math.min(at,layers.length-1)]?.id;selectedMaskId=currentLayer()?.masks?.[0]?.id;
  propertyContext='material';paintTarget='layer';setTool('orbit',false);
  if(selected)expandedLayers.add(selected);
 }
 mark(at);renderLayers();renderProperties();refreshPreview();
}
function rowDelete(label,action){
 return html`<button class="row-delete" title=${label} aria-label=${label} @click=${e=>{e.stopPropagation();action();}}><peent-icon name="trash"></peent-icon></button>`;
}
function selectPaintRow(layer,e){
 const same=selected===layer.id;selected=layer.id;
 if(e.altKey)$('channel-view').value=same&&$('channel-view').value==='paintMask'?'material':'paintMask';
 paintTarget='layer';propertyContext='paint';setTool(tool==='fill'?'fill':'paint',false);renderLayers();renderProperties();refreshPreview();
}
function selectGeneratorRow(layer,mask,e){
 const same=selected===layer.id&&selectedMaskId===mask.id;
 selected=layer.id;selectedMaskId=mask.id;paintTarget='effect';
 const keepFill=tool==='fill'&&!isModifier(mask.mask);
 propertyContext=keepFill?'paint':'generator';setTool(keepFill?'fill':'orbit',false);
 if(e.altKey)$('channel-view').value=same&&$('channel-view').value==='selectedEffect'?'material':'selectedEffect';
 gpu.selectedLayerId=selected;renderLayers();renderProperties();refreshPreview();
}
function thumbnail(canvas,mask){
 if(!canvas)return;
 const signature=JSON.stringify(mask);
 if(layerThumbState.get(canvas)===signature)return;
 renderPresetThumbnail(canvas,{id:mask.id,name:mask.mask,masks:[mask]});layerThumbState.set(canvas,signature);
}
function reorderOnDrop(e,target){
 if(!draggedLayer)return;
 e.preventDefault();e.stopPropagation();
 const from=layers.findIndex(l=>l.id===draggedLayer);
 const to=layers.indexOf(target);
 const above=e.clientY<e.currentTarget.getBoundingClientRect().top+e.currentTarget.clientHeight/2;
 draggedLayer=null;
 document.querySelectorAll('.drop-before,.drop-after').forEach(el=>el.classList.remove('drop-before','drop-after'));
 if(from<0||to<0||from===to)return;
 const moved=layers.splice(from,1)[0],base=layers.indexOf(target);
 const dest=base+(above?1:0);layers.splice(dest,0,moved);
 mark(Math.min(from,dest));renderLayers();
}
function renderLayers(){
 const root=$('layer-list'),active=currentLayer();
 render(html`${repeat([...layers].reverse(),layer=>layer.id,layer=>{
   const i=layers.indexOf(layer),focus=layer.id===selected,expanded=expandedLayers.has(layer.id);
   return html`<div class="layer-block ${focus?'focused-layer':''}" data-layer-group=${layer.id}>
    <div class="layer ${focus?'focused-layer':''} ${focus&&propertyContext==='material'?'selected':''} ${layer.visible?'':'layer-hidden'}"
     data-layer-id=${layer.id} @click=${()=>selectLayerRow(layer)}
     @dragover=${e=>{if(!draggedLayer||draggedLayer===layer.id)return;e.preventDefault();e.dataTransfer.dropEffect='move';const before=e.clientY<e.currentTarget.getBoundingClientRect().top+e.currentTarget.clientHeight/2;e.currentTarget.classList.toggle('drop-before',before);e.currentTarget.classList.toggle('drop-after',!before);}}
     @dragleave=${e=>{e.currentTarget.classList.remove('drop-before','drop-after');}}
     @drop=${e=>reorderOnDrop(e,layer)}>
      <button class="layer-expand" title=${expanded?'Collapse masks':'Expand masks'} aria-label=${expanded?'Collapse masks':'Expand masks'} aria-expanded=${String(expanded)}
       @click=${e=>{e.stopPropagation();if(expanded)expandedLayers.delete(layer.id);else expandedLayers.add(layer.id);renderLayers();}}><peent-icon name=${expanded?'down':'right'}></peent-icon></button>
      <button class="eye" title=${layer.visible?'Hide layer':'Show layer'} aria-label=${layer.visible?'Hide layer':'Show layer'}
       @click=${e=>{e.stopPropagation();layer.visible=!layer.visible;mark(i,'visible');renderLayers();}}><peent-icon name=${layer.visible?'eye':'eyeOff'}></peent-icon></button>
      <button class="layer-select" title=${layer.name} aria-label=${'Select '+layer.name}><span class="swatch" style=${'background:'+layer.color}></span><span class="label">${layer.name}</span></button>
      <span class="layer-row-opacity" title="Layer opacity">${Math.round((layer.opacity??1)*100)}%</span>
      ${rowDelete('Remove '+layer.name,()=>removeLayer(layer))}
      <span class="layer-grip" draggable="true" title="Drag to reorder" aria-hidden="true"
       @dragstart=${e=>{draggedLayer=layer.id;e.dataTransfer.setData('text/plain',layer.id);e.dataTransfer.effectAllowed='move';}}
       @dragend=${()=>{draggedLayer=null;document.querySelectorAll('.drop-before,.drop-after').forEach(el=>el.classList.remove('drop-before','drop-after'));}}><peent-icon name="grip"></peent-icon></span>
    </div>
    ${expanded?html`<div class="mask-children">
      ${gpu.weather.states.has(layer.id)?html`<div class="layer-mask-row weather-row ${focus&&propertyContext==='weather'?'selected':''}">
       <button class="eye" title="Toggle weather" @click=${()=>{layer.weather.enabled=!layer.weather.enabled;mark(i,'paint');renderLayers();if(focus)renderProperties();}}><peent-icon name=${layer.weather.enabled?'eye':'eyeOff'}></peent-icon></button>
       <button class="mask-row-name" @click=${()=>{selected=layer.id;setContext('weather');}}>Weather · ${layer.weather.enabled?'Active':'Bypassed'}</button>
       ${rowDelete('Remove weather',()=>{gpu.weather.clear(layer.id);layer.weather.time=layer.weather.events=0;mark(i,'paint');renderLayers();if(focus)renderProperties();})}
      </div>`:nothing}
      ${layer.paintMaskEnabled!==false?html`<div class="layer-mask-row paint-mask-row ${focus&&paintTarget==='layer'&&propertyContext==='paint'?'selected':''}" @click=${e=>selectPaintRow(layer,e)}>
       <span class="mask-glyph"><peent-icon name="mask"></peent-icon></span><button class="mask-row-name" title="Paint mask · Alt-click to isolate">Paint mask</button>${rowDelete('Remove paint mask',()=>removePaintMask(layer))}
      </div>`:html`<button class="layer-mask-row paint-mask-row" @click=${()=>addPaintMask(layer)} title="Add a paint mask"><peent-icon name="plus"></peent-icon> Paint mask</button>`}
      ${repeat(layer.masks,mask=>mask.id,mask=>html`<div
        class="layer-mask-row smart-mask-row ${focus&&selectedMaskId===mask.id&&paintTarget==='effect'?'selected':''} ${mask.enabled===false?'layer-hidden':''}"
        data-mask-id=${mask.id} @click=${e=>selectGeneratorRow(layer,mask,e)}>
        <button class="eye" aria-label="Toggle generator visibility" title="Toggle generator"
          @click=${e=>{e.stopPropagation();mask.enabled=mask.enabled===false;mark(i,null,mask.id,false);renderLayers();}}><peent-icon name=${mask.enabled===false?'eyeOff':'eye'}></peent-icon></button>
        <canvas class="mask-preview-thumb" width="72" height="48" ${ref(el=>thumbnail(el,mask))}></canvas>
        <button class="mask-row-name" title="Edit generator · Alt-click to isolate mask">${masks.find(m=>m[1]===mask.mask)?.[0]||'Smart mask'}</button>
        <small>${(isModifier(mask.mask)?'':(mask.combine||'multiply')+' · ')+Math.round((mask.opacity??1)*100)+'%'}</small>
        ${rowDelete(isModifier(mask.mask)?'Remove Levels':'Remove generator',()=>removeGenerator(layer,mask))}
      </div>${!isModifier(mask.mask)&&gpu.effectPaintMasks.has(mask.id)?html`<div class="layer-mask-row paint-correction-row" @click=${()=>{selectGeneratorRow(layer,mask,{});setContext('paint');}}>
        <peent-icon name="mask"></peent-icon><button class="mask-row-name">Paint corrections</button>${rowDelete('Remove paint corrections',()=>{gpu.removeMaskPaint(layer,mask.id);mark(i,null,mask.id,false);renderLayers();renderProperties();})}
      </div>`:nothing}`)}
    </div>`:nothing}
   </div>`;
 })}`,root);
 render(active?html`<label class="stack-blend"><span>Blend</span><select class="layer-blend" aria-label="Selected layer blend mode" .value=${live(active.blendMode||'normal')}
 @change=${e=>{active.blendMode=e.target.value;mark(layers.indexOf(active),'blendMode');if(propertyContext==='material')renderProperties();}}>
 ${LAYER_BLENDS.map(([name,value])=>html`<option value=${value} ?selected=${value===(active.blendMode||'normal')}>${name}</option>`)}</select></label>
 <label class="stack-opacity"><span>Opacity</span><input class="layer-opacity" type="number" min="0" max="100" step="1" aria-label="Selected layer opacity (%)"
 .value=${live(String(Math.round((active.opacity??1)*100)))} @change=${e=>{active.opacity=Math.max(0,Math.min(1,Number(e.target.value)/100));mark(layers.indexOf(active),'opacity');renderLayers();if(propertyContext==='material')renderProperties();}}><span>%</span></label>`:nothing,$('layer-composite-bar'));
 $('layer-count').textContent=layers.length+' '+(layers.length===1?'layer':'layers');
 $('btn-layer-up').disabled=!active||layers.indexOf(active)===layers.length-1;
 $('btn-layer-down').disabled=!active||layers.indexOf(active)===0;
 $('btn-remove-layer').disabled=!active;
 $('btn-duplicate-layer').disabled=!active;
}
function numericControl(config){
 return createScrub({...config,onStart:()=>{sliderDragging++;clearTimeout(settleTimer);},
 onFinish:()=>{sliderDragging=Math.max(0,sliderDragging-1);scheduleFinalize(90);}});
}
const colorPicker=createColorPicker({
 onChange:color=>colorEditTarget==='material'?changeMaterialColor(color):changeForegroundColor(color),
 onFinish:()=>{if(colorEditTarget==='material')scheduleFinalize(90);},
 onSample:()=>{sampleTarget=colorEditTarget;setTool('sample');}
});
function changeMaterialColor(color){
 const layer=currentLayer();if(!layer)return;
 layer.color=color;mark(layers.indexOf(layer),'color');
 for(const el of document.querySelectorAll('.material-color-button .material-color-swatch'))el.style.background=color;
 for(const el of document.querySelectorAll('.material-color-button .material-color-hex'))el.textContent=color.toUpperCase();
 const layerRow=$('layer-list').querySelector('[data-layer-id="'+layer.id+'"] .swatch');
 if(layerRow)layerRow.style.background=color;
}
function changeForegroundColor(color){
 foregroundColor=color;
 for(const el of document.querySelectorAll('.foreground-color-button .material-color-swatch'))el.style.background=color;
 for(const el of document.querySelectorAll('.foreground-color-button .material-color-hex'))el.textContent=color.toUpperCase();
}
function colorButton(target='material'){
 const layer=currentLayer(),value=target==='material'?layer.color:foregroundColor;
 const b=button('',()=>{
   colorEditTarget=target;
   colorPicker.open(b,target==='material'?layer.color:foregroundColor,target==='material'?'Material color':'Next paint color');
 },'color-button '+target+'-color-button');
 b.setAttribute('aria-label',target==='material'?'Open material color wheel':'Open paint color wheel');b.setAttribute('aria-expanded','false');
 b.title=target==='material'?'Change selected material color':'Choose the color for your next paint layer (C) — does not recolor existing layers';
 const chip=document.createElement('span');chip.className='material-color-swatch';chip.style.background=value;
 const label=document.createElement('span');label.className='material-color-hex';label.textContent=value.toUpperCase();
 b.append(chip,label);return b;
}
function newColorPaintLayer(){
 if(busy||!gpu.maps.position){status('Bake mesh maps before painting');return;}
 const src=currentLayer()||{roughness:.58,metallic:0,height:0};
 const layer=newLayer({name:'Paint · '+foregroundColor.toUpperCase(),color:foregroundColor,roughness:src.roughness,metallic:src.metallic,
  height:src.height,variation:0,mask:0,masks:[]});
 const at=layers.length;layers.push(layer);gpu.layers=layers;
 gpu.fillMask(layer,0);selected=layer.id;selectedMaskId=null;paintTarget='layer';propertyContext='paint';expandedLayers.add(selected);
 brushValue=1;setTool(tool==='fill'?'fill':'paint',false);$('channel-view').value='material';
 mark(at);renderLayers();renderProperties();refreshPreview();
 status('New color layer · '+(tool==='fill'?'click a region to reveal the material':'paint to reveal the material'));
}
function workingBrush(){
 return normalizeBrush({...brushRecipe,id:brushPreset,shape:brushShape,radius:brushRadius,screenSize:screenBrushSize,
  hardness:brushHardness,strength:brushStrength,spacing:brushSpacing,grain:brushGrain,scatter:brushJitter});
}
function applyBrushRecipe(recipe){
 const p=normalizeBrush(recipe);brushRecipe=p;brushPreset=p.id;brushShape=p.shape;
 brushRadius=p.radius;screenBrushSize=p.screenSize;brushHardness=p.hardness;brushStrength=p.strength;
 brushSpacing=p.spacing;brushGrain=p.grain;brushJitter=p.scatter;brushRevision++;renderProperties();
}
function pickBrush(id){
 const p=brushWorkshop.find(id);if(p)applyBrushRecipe(p);
}
let quickToolbarKey='';
function renderQuickToolbar(){
 const material=$('quick-material'),brush=$('quick-brush');
 const layer=currentLayer(),activeTool=tool==='sample'?sampleReturnTool:tool,active=['paint','erase','restore','fill'].includes(activeTool);
 const key=JSON.stringify([layer?.id,activeTool,busy,!!gpu.maps.position,brushPreset,brushRadius,brushHardness,brushStrength,brushValue,fillMode,uvTab,brushProjection,screenBrushSize,brushRevision]);
 if(key===quickToolbarKey)return;
 quickToolbarKey=key;
 material.replaceChildren();brush.replaceChildren();
 brush.hidden=!active||!layer;material.hidden=!layer&&!gpu.maps.position;
 if(!material.hidden){
  material.append(colorButton('foreground'));
  const create=button('Paint layer',newColorPaintLayer,'new-color-paint');
  create.prepend(icon('plus'));create.id='btn-color-paint';create.disabled=busy||!gpu.maps.position;create.title='Create a new editable material on top with an empty paint mask (N)';
  material.append(create);
 }
 if(!active||!layer)return;
 const slider=(name,id,min,max,step,value,fn)=>brush.append(createScrub({name,id,min,max,step,value,onChange:fn,compact:true,defaultValue:value}));
 if(activeTool==='fill'){
  const modes=document.createElement('div');modes.className='fill-mode-group';modes.setAttribute('role','group');modes.setAttribute('aria-label','Fill region');
  for(const [id,label,description] of fillModes){
   const b=button(label,()=>{fillMode=id;renderQuickToolbar();});b.id='fill-mode-'+id;b.title=description;b.setAttribute('aria-pressed',String(fillMode===id));modes.append(b);
  }
  brush.append(modes);slider('Value','quick-fill-value',0,1,.01,brushValue,v=>brushValue=v);
  const invert=button('B/W',()=>{brushValue=brushValue===0?1:0;renderQuickToolbar();});invert.id='fill-invert';invert.title='Switch between black and white (X)';invert.setAttribute('aria-label','Switch fill value between black and white');brush.append(invert);
 }else{
 if(!uvTab){
   const projection=document.createElement('select');projection.id='brush-projection';projection.title='Screen: project through the viewport onto visible geometry. Surface: paint around a picked 3D point.';projection.setAttribute('aria-label','Brush projection');
   for(const [id,label] of [['screen','Screen projection'],['surface','Surface brush']]){const o=document.createElement('option');o.value=id;o.textContent=label;if(id==='screen'&&!screenProjectionAvailable){o.disabled=true;o.textContent='Screen (GPU unsupported)';}projection.append(o);}
   projection.value=brushProjection;projection.onchange=()=>{if(painting)stop();brushProjection=projection.value;$('brush-cursor').hidden=true;renderQuickToolbar();};brush.append(projection);
 }
 const select=document.createElement('select');select.id='brush-preset';select.title='Brush preset';select.setAttribute('aria-label','Brush preset');
 const available=brushWorkshop.presets();
 if(!available.some(p=>p.id===brushPreset))available.push(workingBrush());
 for(const p of available){const o=document.createElement('option');o.value=p.id;o.textContent=p.name;select.append(o);}
 select.value=brushPreset;select.onchange=()=>pickBrush(select.value);brush.append(select);
 const edit=button('',()=>brushWorkshop.open());edit.append(icon('settings'));edit.id='btn-brush-workshop';edit.title='Open brush settings and preset gallery';edit.setAttribute('aria-label','Open brush workshop');brush.append(edit);
 if(screenPainting())slider('Size (px)','quick-size',4,600,1,screenBrushSize,v=>screenBrushSize=v);
 else slider('Size','quick-size',.005,.6,.005,brushRadius,v=>brushRadius=v);
 slider('Hardness','quick-hardness',.01,.99,.01,brushHardness,v=>brushHardness=v);
 slider('Flow','quick-flow',.02,1,.01,brushStrength,v=>brushStrength=v);
 if(activeTool==='paint')slider('Mask','quick-value',0,1,.01,brushValue,v=>brushValue=v);
 }
 const undo=button('',()=>undoRedo(false));undo.append(icon('undo'));undo.id='btn-undo-paint';undo.title='Undo stroke (Ctrl+Z)';undo.setAttribute('aria-label','Undo stroke');
 const redo=button('',()=>undoRedo(true));redo.append(icon('redo'));redo.id='btn-redo-paint';redo.title='Redo stroke (Ctrl+Shift+Z)';redo.setAttribute('aria-label','Redo stroke');
 brush.append(undo,redo);
}
function undoRedo(redo){
 if((redo?gpu.redoPaint():gpu.undoPaint())){mark(Math.max(0,layers.findIndex(l=>l.id===selected)),'paint',null,false);renderLayers();}
}
function setContext(context){
 const layer=currentLayer();if(!layer)return;
 propertyContext=context;
 if(context==='weather'){$('channel-view').value='material';expandedLayers.add(layer.id);paintTarget='layer';setTool('weather',false);}
 else if(context==='paint'){
   if(paintTarget==='effect'&&!layer.masks.some(m=>m.id===selectedMaskId&&!isModifier(m.mask)))paintTarget='layer';
   if(!['paint','erase','restore','fill'].includes(tool))setTool('paint',false);
 }else{
   if(context==='material')paintTarget='layer';
   else if(layer.masks.length)paintTarget='effect';
   setTool('orbit',false);
 }
 renderLayers();renderProperties();refreshPreview();
}
function renderProperties(){
 colorPicker.close();
 let root=$('layer-properties');root.replaceChildren();
 renderQuickToolbar();
 const layer=currentLayer();
 if(!layer){root.textContent='Add a material or paint layer to get started.';$('property-tabs').replaceChildren();$('property-title').textContent='Properties';$('tool-restore').disabled=true;return;}
 normalizeLayerMasksIfMissing(layer);
 const index=()=>layers.indexOf(layer);
 let effect=layer.masks.find(e=>e.id===selectedMaskId)||layer.masks[0];
 if(effect)selectedMaskId=effect.id;
 const tabs=$('property-tabs');tabs.replaceChildren();
 for(const [id,title] of [['material','Material'],['generator','Generators'],['paint','Paint'],['weather','Weather']]){
   const tab=button(title,()=>setContext(id));tab.id='context-'+id;tab.classList.toggle('selected',propertyContext===id);
   tab.setAttribute('aria-pressed',String(propertyContext===id));tabs.append(tab);
 }
 $('property-title').textContent=propertyContext==='generator'&&effect?masks.find(m=>m[1]===effect.mask)?.[0]||'Generator':propertyContext==='paint'?(paintTarget==='effect'?'Paint generator mask':'Paint layer mask'):layer.name;

 $('tool-restore').disabled=paintTarget!=='effect'||!effect||isModifier(effect.mask);
 function section(text){const el=document.createElement('div');el.className='section-label';el.textContent=text;root.append(el);}
 function row(name,element,onChange,event='input'){
   const wrap=document.createElement('div');wrap.className='row';
   const label=document.createElement('label');label.textContent=name;
   wrap.append(label,element);
   element.addEventListener(event,()=>{onChange(element.value);});
   root.append(wrap);
 }
 function textInput(name,field){
   const input=document.createElement('input');input.type='text';input.value=layer[field];
   row(name,input,v=>{layer[field]=v;mark(index(),field);renderLayers();},'change');
 }
 function colorInput(){
   const wrap=document.createElement('div');wrap.className='row color-row';const label=document.createElement('label');label.textContent='Color';wrap.append(label,colorButton());root.append(wrap);
 }
 function slider(name,field,min,max,step,owner=layer,regenerate=true){
   const value=Number(owner[field]??PARAM_DEFAULTS[field]??0);
   const isMask=owner!==layer;
   const resetValue=isMask
     ?(GENERATOR_DEFAULTS[owner.mask]||{})[field]??(field==='angleThreshold'?(EDGE_ANGLE_TYPES.has(owner.mask)?20:180):PARAM_DEFAULTS[field]??1)
     :PARAM_DEFAULTS[field]??value;
   root.append(numericControl({name,value,min,max,step,defaultValue:resetValue,
     onChange:v=>{
       owner[field]=v;
       mark(index(),field,isMask?owner.id:null,regenerate);
     }}));
 }
 function dropdown(name,field,options,owner=layer,callback=null,regenerate=true){
   const el=document.createElement('select');
   for(const [text,value] of options){
     const opt=document.createElement('option');opt.textContent=text;opt.value=String(value);
     if(String(owner[field])===String(value))opt.selected=true;
     el.append(opt);
   }
   row(name,el,value=>{
     owner[field]=typeof owner[field]==='number'?Number(value)
       :typeof owner[field]==='boolean'?value==='true':value;
     if(callback)callback();
     mark(index(),field,owner===layer?null:owner.id,regenerate);
   },'change');
 }
 if(propertyContext==='weather'){
  const settings=weatherSettings(layer);
  if(!gpu.maps.position){root.textContent='Bake mesh maps to simulate surface weathering.';return;}
  function choice(name,key,choices){
   const el=document.createElement('select');el.id='weather-'+key;
   choices.forEach((v,i)=>{if(v)el.append(new Option(v,String(i)));});el.value=String(settings[key]);
   row(name,el,v=>{settings[key]=Number(v);if(key==='profile')mark(index(),'paint');renderProperties();},'change');
  }
  const top=button('＋ Weather visible stack',()=>{
   const overlay=newLayer({name:'Surface weather',texturesOnly:true,masks:[],opacity:1});
   overlay.weather={...settings,kind:6,enabled:true,time:0,events:0};
   layers.push(overlay);selected=overlay.id;selectedMaskId=null;
   mark(layers.length-1);setContext('weather');
  });
  top.id='weather-stack';top.title='Add a transparent weather layer above all visible materials';
  root.append(top);
  if(!layer.visible||layer.opacity<1||layer.masks.some(m=>m.mask&&m.enabled!==false)||index()<layers.length-1){
   const note=document.createElement('div');note.className='texture-map-summary';
   note.textContent=!layer.visible?'Layer hidden. Show it to see weather.':'Layer masks, opacity and layers above limit where weather appears.';
   root.append(note);
  }
  choice('Material','profile',['Paint over steel','Bare steel / iron','Non-rusting metal','Paint over non-rusting base']);
  choice('Tool','kind',['Impact','Scratch','Water drop','Dirt splatter',null,null,'Aging brush']);
  const control=(name,key,min,max,step)=>root.append(numericControl({name,value:settings[key],min,max,step,defaultValue:weatherDefaults(layer)[key],onChange:v=>{settings[key]=v;if(key==='relief'||key==='saturation'||key==='noiseSize')mark(index(),'paint');}}));
  if(settings.kind===6)control('Aging speed / s','speed',1,60,1);
  else control('Force','force',.05,2,.05);
  control(settings.kind===6?'Brush radius':'Contact radius','radius',.025,.6,.005);
  if(settings.kind<=1)control('Hit variation','scatter',0,1,.01);
  if(settings.kind===1)control('Scratch angle','angle',-180,180,1);
  control('Size','noiseSize',.25,4,.05);
  control('Surface relief','relief',0,2,.05);
  section('Environmental exposure');
  if(settings.profile<2){control('Rust rate','corrosion',0,3,.05);control('Rust saturation','saturation',0,1,.01);}
  control('Rain & leaks','rain',0,1,.01);control('Erosion','abrasion',0,1,.01);
  control('Wash strength','wash',0,4,.05);
  section('Build-up');
  control('Dirt & dust','dust',0,1,.01);control('Mud','mud',0,1,.01);
  control('Sand','sand',0,1,.01);control('Leaf fragments','leaves',0,1,.01);
  section('Metal bombardment');
  choice('Fragment','shape',['Random mix','Block','Sliver','Shard']);
  control('Launch speed','launch',.25,5,.05);
  control('Fragment size','fragment',.015,.25,.005);
  control('Count','shots',8,160,8);
  const actions=document.createElement('div');actions.className='property-actions weather-actions';
  const action=(id,label,fn)=>{const b=button(label,fn);b.id='weather-'+id;actions.append(b);return b;};
  action('age','Age × 10',()=>runWeather(layer,5,null,10));
  action('wash','Rinse × 10',()=>runWeather(layer,8,null,10)).title='Wash away loose dirt and carry rust stains downhill. Attached rust stays in place.';
  action('bombard','Bombard',()=>runWeather(layer,7,null,Math.ceil(settings.shots/8)));
  action('storm','Age + impacts × 10',()=>runWeather(layer,4,null,10));
  const has=gpu.weather.states.has(layer.id);
  action('toggle',settings.enabled?'Bypass':'Enable',()=>{settings.enabled=!settings.enabled;mark(index(),'paint');renderLayers();renderProperties();}).disabled=!has;
  action('reset','Reset',()=>{gpu.weather.clear(layer.id);settings.time=settings.events=0;mark(index(),'paint');renderLayers();renderProperties();}).disabled=!has;
  root.insertBefore(actions,top.nextSibling);
  const hint=document.createElement('div');hint.className='texture-map-summary';hint.textContent=settings.kind===6?'Hold or drag to age locally. Speed is measured in exposure steps per second.':settings.time+' exposure steps · '+settings.events+' events. Click repeatedly to build damage. Alt-drag to orbit. '+(settings.profile===0?'Chips expose lower layers. Age to rust the exposed steel.':'');root.append(hint);
  return;
 }
 if(propertyContext==='material'){
 const assigned=layerTextureMaps(layer);const count=Object.keys(assigned).length;
 textInput('Name','name');
 if(!layer.texturesOnly||assigned.baseColor)colorInput();
 if(!assigned.roughness&&!layer.texturesOnly)slider('Roughness','roughness',0,1,.01);
 if(!assigned.metalness&&!layer.texturesOnly)slider('Metallic','metallic',0,1,.01);
 if(assigned.height||!layer.texturesOnly)slider(assigned.height?'Height offset':'Relief height','height',-.45,.45,.005);
 const texDetails=document.createElement('wa-details');texDetails.className='advanced-settings';texDetails.summary='Textures & projection'+(count?' · '+count:'');texDetails.open=count>0;root.append(texDetails);root=texDetails;
 const imageRow=document.createElement('div');imageRow.className='property-actions';
 const edit=button(count?'Edit texture set':'Assign textures',()=>{if(!busy){if(painting)stop();textureSet.open(layer);}});edit.id='btn-edit-texture-set';imageRow.append(edit);root.append(imageRow);
 if(count){const summary=document.createElement('div');summary.className='texture-map-summary';summary.textContent=TEXTURE_CHANNELS.filter(([key])=>assigned[key]).map(([,label])=>label).join(' · ');root.append(summary);}
 dropdown('Projection','projection',[['Triplanar','triplanar'],['UV','uv']]);slider(count?'Tiling scale':'Pattern scale','scale',.1,20,.1);
 if(assigned.normal)slider('Normal strength','normalStrength',0,2,.05);
 if(!layer.texturesOnly||assigned.baseColor)slider('Variation','variation',0,1,.01);
 return;
 }
 if(propertyContext==='generator'){
 section('Smart masks');
 const addRow=document.createElement('div');addRow.className='mask-add-row';
 const addSelect=document.createElement('select');addSelect.id='mask-add-type';
 addSelect.setAttribute('aria-label','Add smart mask generator');
 for(const [name,value] of masks){
   const option=document.createElement('option');option.value=String(value);option.textContent=name;
   if(value===1)option.selected=true;
   addSelect.append(option);
 }
 const add=button('Mask',()=>{
   const created=createMaskEntry(Number(addSelect.value));
   layer.masks.push(created);selectedMaskId=created.id;paintTarget='effect';expandedLayers.add(layer.id);
   mark(index(),null,created.id);renderProperties();renderLayers();
 });
 add.prepend(icon('plus'));
 const browse=button('Presets',()=>maskPresetBrowser.open());browse.prepend(icon('grid'));
 browse.id='btn-browse-masks';browse.title='Browse smart-mask preset library';
 add.id='btn-add-smart-mask';addRow.append(addSelect,add,browse);root.append(addRow);
 if(effect){
   const actions=document.createElement('div');actions.className='property-actions';
   const at=layer.masks.indexOf(effect);
   actions.append(
     button('↑',()=>{if(at<1)return;[layer.masks[at-1],layer.masks[at]]=[layer.masks[at],layer.masks[at-1]];mark(index(),null,effect.id,false);renderProperties();}),
     button('↓',()=>{if(at>=layer.masks.length-1)return;[layer.masks[at+1],layer.masks[at]]=[layer.masks[at],layer.masks[at+1]];mark(index(),null,effect.id,false);renderProperties();}),
     button('− Remove',()=>removeGenerator(layer,effect))
   );
   for(const [idx,name,title] of [[0,'upArrow','Move generator up'],[1,'downArrow','Move generator down'],[2,'trash','Remove generator']]){const b=actions.children[idx];b.replaceChildren(icon(name),...(idx===2?[document.createTextNode('Remove')]:[]));b.title=title;b.setAttribute('aria-label',title);}
   root.append(actions);
   dropdown('Generator','mask',masks,effect,()=>{
     const id=effect.id,enabled=effect.enabled,combine=effect.combine,opacity=effect.opacity;
     if(isModifier(effect.mask))gpu.removeMaskPaint(layer,id);
     Object.assign(effect,createMaskEntry(effect.mask));
     effect.id=id;effect.enabled=enabled;effect.combine=combine;effect.opacity=opacity;
     renderProperties();renderLayers();
   });
   const description=document.createElement('p');description.className='mask-description';
   description.textContent=maskDescription[effect.mask]||'';root.lastElementChild.title=description.textContent;
   if(!isModifier(effect.mask))dropdown('Combine','combine',[
     ['Replace','replace'],['Multiply','multiply'],['Add','add'],
     ['Subtract','subtract'],['Max','max'],['Min','min'],
     ['Screen','screen'],['Overlay','overlay'],['Difference','difference'],
     ['Darken','darken'],['Lighten','lighten']
   ],effect,null,false);
   slider(isModifier(effect.mask)?'Modifier opacity':'Mask opacity','opacity',0,1,.01,effect,false);
   if(isModifier(effect.mask)){
     slider('Level min','levelMin',0,1,.01,effect,false);
     slider('Level max','levelMax',0,1,.01,effect,false);
     const help=document.createElement('p');help.className='mask-description';
     help.textContent='Min maps to black; Max maps to white. Values outside the range are clipped. Drag or reorder this modifier to adjust all preceding masks.';
     root.append(help);
   }else{
   // Edge types use minimum geometric dihedral angle. Other generators
   // use maximum surface tilt measured from world up (180° = unrestricted).
   if(effect.mask!==0&&!isOrganicNoise(effect.mask))slider('Angle threshold','angleThreshold',0,180,1,effect);
   const angleHelp=document.createElement('p');angleHelp.className='property-help';
   angleHelp.textContent=[8,9].includes(effect.mask)
     ?'Sources are always physical upper edges/ledges. Minimum edge angle; 180° means no angle filtering for legacy projects.'
     :EDGE_ANGLE_TYPES.has(effect.mask)
     ?'Minimum face-to-face angle for real convex/concave geometry. UV seams and coplanar edges are ignored.'
     :'Maximum permitted surface angle from upward. 180° means unrestricted.';
   if(effect.mask!==0&&!isOrganicNoise(effect.mask))root.lastElementChild.title=angleHelp.textContent;
   if(effect.mask!==0){
     slider('Mask scale','scale',.1,20,.1,effect);
     slider('Noise seed','seed',0,999,1,effect);
     slider('Contrast','contrast',.2,8,.05,effect);
     if(isNoiseMask(effect.mask)){
       if(isOrganicNoise(effect.mask)){
         slider('Detail','noiseDetail',0,1,.01,effect);
         slider('Warp','noiseWarp',0,1,.01,effect);
       }
       slider('Level min','levelMin',0,1,.01,effect);
       slider('Level max','levelMax',0,1,.01,effect);
     }
     if([1,2,3,4,5,6,7,10,11,13].includes(effect.mask)){
       slider(effect.mask===1?'Breakup intensity':'Grunge intensity','breakup',0,1,.01,effect);
       dropdown('Grunge type','noiseType',GRUNGE_TYPES,effect,renderProperties);
       if(effect.noiseType>0){
         slider('Grunge detail','noiseDetail',0,1,.01,effect);
         slider('Grunge warp','noiseWarp',0,1,.01,effect);
       }
       slider('Grunge min','noiseMin',0,1,.01,effect);
       slider('Grunge max','noiseMax',0,1,.01,effect);
       slider('Breakup hardness','breakupHardness',0,1,.01,effect);
       slider('Grunge scale','breakupScale',.2,8,.1,effect);
       if(effect.mask===1){
         slider('Breakup position','breakupPosition',0,1,.01,effect);
         slider('Breakup band width','breakupWidth',.01,2,.01,effect);
         const bandHelp=document.createElement('p');bandHelp.className='property-help';
         bandHelp.textContent='Position 0 = unworn surface, 1 = physical edge. Set Position to 1 to chip right into the 100% worn edge core. Band width up to 2 can cover the full edge-to-surface transition; existing defaults keep the core intact.';
         root.lastElementChild.title=bandHelp.textContent;
       }
     }
     if([1,2,10,9,11].includes(effect.mask)){
       slider('Edge distance','edgeDistance',.002,.3,.001,effect);
       slider('Edge softness','softness',.01,.95,.01,effect);
     }
     if(effect.mask===1)slider('AO protection','aoProtect',0,1,.01,effect);
     if([8,9,10,12].includes(effect.mask)){
       if(effect.mask===8||effect.mask===9){
         const help=document.createElement('p');help.className='property-help';
         help.textContent='Streams emit only from upper geometric edges/ledges and follow downhill face adjacency. Density selects source particles; Length controls travel distance.';
         root.lastElementChild.title=help.textContent;
       }
       slider('Density','density',0,1,.01,effect);
       slider('Length','length',.05,4,.01,effect);
       slider('Line width','width',.004,.4,.002,effect);
     }
     if(effect.mask===13){
       dropdown('Curvature region','meanCurvatureRegion',[
         ['Convex',0],['Concave',1],['Both',2],['Signed (grey = flat)',3]
       ],effect);
       slider('Curvature smoothing','meanCurvatureSmoothing',0,1,.01,effect);
       slider('Curvature cutoff','meanCurvatureCutoff',0,.95,.01,effect);
       slider('Curvature intensity','meanCurvatureIntensity',.1,8,.1,effect);
     }
     if(effect.mask===12)slider('Scratch angle','direction',-180,180,1,effect);
     if([8,9,10].includes(effect.mask))slider('Gravity','gravity',0,1,.01,effect);
     if([9,10,11].includes(effect.mask))slider('Cavity influence','cavity',0,1,.01,effect);
     if(effect.mask===11)slider('Top bias','topBias',0,1,.01,effect);
     dropdown('Invert','maskInvert',[['Normal',false],['Inverted',true]],effect);
   }
   }
 }else{
   const empty=document.createElement('p');empty.className='mask-description';
   empty.textContent='No smart masks: this material fills the entire surface. Add a mask to limit its coverage.';
   root.append(empty);
 }
 const advanced=document.createElement('wa-details');advanced.className='advanced-settings';advanced.id='generator-advanced';advanced.summary='UV seam correction';root.append(advanced);
 const seamRow=document.createElement('div');seamRow.className='seam-fix-row';
 const seamToggle=document.createElement('input');seamToggle.type='checkbox';
 seamToggle.id='seam-fix-enabled';seamToggle.checked=gpu.seamFixEnabled;
 const seamLabel=document.createElement('label');seamLabel.htmlFor='seam-fix-enabled';
 seamLabel.textContent='Correct smooth UV cuts in ray maps';
 seamRow.append(seamToggle,seamLabel);
 const updateSeams=()=>{
   for(let i=0;i<layers.length;i++)gpu.markDirty(i,{smart:true,effectChanged:false});
   mark(0,null,null,false);
 };
 seamToggle.addEventListener('change',()=>{gpu.seamFixEnabled=seamToggle.checked;updateSeams();});
 advanced.append(seamRow);
 advanced.append(numericControl({
   name:'Seam blend width (px)',value:gpu.seamFixWidth,min:1,max:12,
   step:.5,defaultValue:3.5,
   onChange:value=>{gpu.seamFixWidth=value;updateSeams();}
 }));
 const seamHint=document.createElement('p');seamHint.className='property-help';
 seamHint.textContent='Corrects small ray-map sampling differences across smooth, 3D-welded UV cuts. Geometric edge and curvature fields are never blurred across UV cuts.';
 seamRow.title=seamHint.textContent;
 const hint=document.createElement('p');hint.className='property-help';
 hint.textContent='Mask effects combine in listed order, then the painted mask is applied. Each generator has independent settings and can be reordered.';
 return;
 }
 section('Target');
 const paintMode=document.createElement('div');paintMode.className='paint-target-tabs';
 const layerPaint=button('Layer mask',()=>{
   paintTarget='layer';if(tool==='restore')setTool('paint',false);renderLayers();renderProperties();
 });layerPaint.id='paint-target-layer';
 const smartPaint=button('Smart mask',()=>{
   if(!effect||isModifier(effect.mask)){status('Select a paintable smart mask');return;}
   paintTarget='effect';renderLayers();renderProperties();
 });smartPaint.id='paint-target-effect';
 layerPaint.prepend(icon('mask'));smartPaint.prepend(icon('grid'));
 layerPaint.classList.toggle('selected',paintTarget==='layer');
 smartPaint.classList.toggle('selected',paintTarget==='effect');
 smartPaint.disabled=!effect||isModifier(effect.mask);
 paintMode.append(layerPaint,smartPaint);root.append(paintMode);
 const targetHelp=document.createElement('p');targetHelp.className='property-help';
 targetHelp.textContent=paintTarget==='effect'
   ?'Paint white to reveal or black to remove this procedural mask. Use Restore to erase only your painted corrections; the generator remains editable.'
   :'Paint white to reveal or black to hide the entire material layer. Smart masks remain unchanged.';
 paintMode.title=targetHelp.textContent;
 const maskActions=document.createElement('div');maskActions.className='property-actions';
 if(paintTarget==='effect'&&effect){
   maskActions.append(
     button('Clear corrections',()=>{
       gpu.beginPaintStroke(layer,effect.id);gpu.clearEffectPaint(layer,effect.id,null);
       mark(index(),null,effect.id,false);renderLayers();
     }),
     button('Mask black',()=>{
       gpu.beginPaintStroke(layer,effect.id);gpu.clearEffectPaint(layer,effect.id,0);
       mark(index(),null,effect.id,false);renderLayers();
     }),
     button('Mask white',()=>{
       gpu.beginPaintStroke(layer,effect.id);gpu.clearEffectPaint(layer,effect.id,1);
       mark(index(),null,effect.id,false);renderLayers();
     })
   );
 }else if(layer.paintMaskEnabled===false){
   maskActions.append(button('Add paint mask',()=>addPaintMask(layer)));
 }else{
   maskActions.append(
     button('Clear mask',()=>{gpu.beginPaintStroke(layer);gpu.fillMask(layer,0);mark(index(),null,null,false);}),
     button('Fill mask',()=>{gpu.beginPaintStroke(layer);gpu.fillMask(layer,1);mark(index(),null,null,false);})
   );
 }
 root.append(maskActions);
 if(tool==='fill')return;
 section('Brush dynamics');
 const editBrush=button('Edit brush / gallery',()=>brushWorkshop.open());editBrush.className='wide';root.append(editBrush);
 for(const [name,key,min,max,step,get,set] of [
   ['Spacing','brushSpacing',.07,1.5,.01,()=>brushSpacing,v=>brushSpacing=v],
   ['Grain','brushGrain',0,1,.01,()=>brushGrain,v=>brushGrain=v],
   ['Scatter','brushJitter',0,10,.01,()=>brushJitter,v=>brushJitter=v]
 ]){
   root.append(numericControl({name,value:get(),min,max,step,defaultValue:BRUSH_DEFAULTS[key],onChange:set}));
 }
 if(paintTarget==='effect'&&effect){
   const restore=button('Restore generated coverage',()=>setTool('restore'));restore.id='tool-restore-inline';restore.className='wide';root.append(restore);
 }
 const brushHelp=document.createElement('p');brushHelp.className='property-help';
 brushHelp.textContent='Alt + drag: orbit · [ / ]: size · X: paint/erase · C: color · N: new paint layer · I: sample · B/E/R/G: tools.';
 root.append(brushHelp);
}
function normalizeLayerMasksIfMissing(layer){
 if(!Array.isArray(layer.masks))normalizeLayerMasks(layer,true);
}
function addLayer(template={}){
  const layer=newLayer(template);
  const i=layers.findIndex(l=>l.id===selected);
  layers.splice(i+1,0,layer);selected=layer.id;expandedLayers.add(selected);selectedMaskId=layer.masks[0]?.id;propertyContext='material';paintTarget='layer';setTool('orbit',false);
  mark(Math.max(0,i+1));renderLayers();renderProperties();
}
function moveLayer(amount){
  const i=layers.findIndex(l=>l.id===selected),dest=i+amount;
  if(i<0||dest<0||dest>=layers.length)return;
  const [layer]=layers.splice(i,1);layers.splice(dest,0,layer);
  mark(Math.min(i,dest));renderLayers();
}
$('btn-add-layer').onclick=()=>addLayer(presets[Number($('new-layer-preset').value)]||presets[4]);
$('btn-duplicate-layer').onclick=async()=>{
  const source=currentLayer();if(!source)return;
  const {id,...copy}=source;
  const template={...copy,name:source.name+' copy',
    masks:source.masks.map(({id,...effect})=>({...effect}))};
  const clone=newLayer(template);
  const position=layers.indexOf(source);
  layers.splice(position+1,0,clone);gpu.layers=layers;
  gpu.duplicateLayerPaint(source,clone);
  if(Object.keys(layerTextureMaps(clone)).length)await gpu.setLayerImage(clone);
  selected=clone.id;selectedMaskId=clone.masks[0]?.id;propertyContext='material';paintTarget='layer';setTool('orbit',false);
  expandedLayers.add(clone.id);
  mark(position+1);renderLayers();renderProperties();
};
$('btn-remove-layer').onclick=()=>removeLayer(currentLayer());
$('btn-layer-up').onclick=()=>moveLayer(1);
$('btn-layer-down').onclick=()=>moveLayer(-1);

const bakeDialog=$('mesh-bake-dialog');
function closeBakeDialog(){if(busy)return;bakeDialog.hidden=true;$('btn-mesh-maps').focus();}
$('btn-mesh-maps').onclick=()=>{if(busy)return;bakeDialog.hidden=false;$('mesh-bake-close').focus();};
$('mesh-bake-close').onclick=closeBakeDialog;
$('mesh-bake-cancel').onclick=closeBakeDialog;
bakeDialog.addEventListener('click',e=>{if(e.target===bakeDialog)closeBakeDialog();});
bakeDialog.addEventListener('keydown',e=>{if(e.key==='Escape'&&!busy){e.preventDefault();closeBakeDialog();}});
async function bake({closeOnSuccess=false}={}){
  if(busy)return;
  beginOperation('Baking mesh maps','Preparing background bake…');$('btn-bake').disabled=true;
  let success=false;
  try{
    await paintOpportunity();
    gpu.sampleCount=Number($('samples').value);
    gpu.rayDistance=Number($('ray-distance').value);
    const newSize=Number($('resolution').value);
    if(newSize!==gpu.size)gpu.setResolution(newSize);
    await gpu.bake(reportOperation);
    if($('channel-view').value==='uvLayout')$('channel-view').value='material';
    refreshPreview();
    if(gpu.model.uvOverlap>.025){
      $('mesh-info').textContent=gpu.model.name+' · '+gpu.model.triangleCount.toLocaleString()+' tris · '+gpu.model.meshCount+' mesh(es) · UV overlaps '+Math.round(gpu.model.uvOverlap*100)+'%';
    }
    if(gpu.model.missingUVs)status('Baked · triangle-atlas fallback UVs. Author UVs for best results.');
    else status('Mesh maps baked · '+gpu.size+'px');
    $('map-bake-status').textContent='✓ Mesh maps baked at '+gpu.size+'px · '+gpu.sampleCount+' ray samples';
    success=true;
  }catch(error){
    console.error(error);status('Bake error: '+error.message);
    $('map-bake-status').textContent='Bake failed · '+error.message;
  }finally{
    endOperation();$('btn-bake').disabled=false;
    if(success&&closeOnSuccess)closeBakeDialog();
    if(propertyContext==='weather')renderProperties();
  }
}
$('btn-bake').onclick=()=>bake({closeOnSuccess:true});
$('ray-distance').oninput=e=>{$('ray-distance-number').value=Number(e.target.value).toFixed(2);};
$('ray-distance-number').onchange=e=>{
 const n=Number(e.target.value);
 const value=Number.isFinite(n)?Math.max(.03,Math.min(1.5,n)):.35;
 $('ray-distance').value=value;
 e.target.value=value.toFixed(2);
};
$('ray-distance-reset').onclick=()=>{
 $('ray-distance').value='.35';
 $('ray-distance-number').value='.35';
};
$('channel-view').onchange=()=>{
  if($('channel-view').value==='uvLayout'){uvTab=true;setTool('orbit',false);toggleView();}
  else refreshPreview();
};
$('tab-3d').onclick=()=>{uvTab=false;if($('channel-view').value==='uvLayout')$('channel-view').value='material';toggleView();};
$('tab-uv').onclick=()=>{uvTab=true;if(!gpu.maps.position&&gpu.model?.geometry.getAttribute('uv'))$('channel-view').value='uvLayout';toggleView();};
function toggleView(){
  if(painting)stop();
  $('brush-cursor').hidden=true;
  $('tab-3d').classList.toggle('selected',!uvTab);
  $('tab-uv').classList.toggle('selected',uvTab);
  renderQuickToolbar();refreshPreview();
}
function setTool(name,render=true){
 if(painting)stop();
 if(name==='restore'&&(paintTarget!=='effect'||!currentLayer()?.masks.some(m=>m.id===selectedMaskId&&!isModifier(m.mask)))){
   status('Select an individual smart mask before restoring its generated coverage');return;
 }
 if(name==='sample'&&!gpu.maps.position){status('Bake mesh maps before sampling color');return;}
 if(name==='sample'&&tool!=='sample'){sampleReturnTool=tool;status('Click the model or UV view to sample base color');}
 tool=name;temporaryOrbit=false;
 $('brush-cursor').hidden=true;
 if(['paint','erase','restore','fill'].includes(name))propertyContext='paint';
 else if(name!=='weather'&&propertyContext==='weather')propertyContext='material';
 else if(name==='orbit'&&propertyContext==='paint')propertyContext=paintTarget==='effect'?'generator':'material';
 ['orbit','paint','erase','restore','fill','sample'].forEach(id=>{const el=$('tool-'+id);el?.classList.toggle('active',id===name);el?.setAttribute('aria-pressed',String(id===name));});
 $('tool-restore').disabled=paintTarget!=='effect'||!currentLayer()?.masks.some(m=>m.id===selectedMaskId&&!isModifier(m.mask));
 gpu.controls.enabled=name==='orbit'&&!uvTab;
 gpu.renderer.domElement.style.cursor=name==='orbit'?'grab':'crosshair';
 if(render){renderLayers();renderProperties();refreshPreview();}
}
$('tool-orbit').onclick=()=>setTool('orbit');
$('tool-paint').onclick=()=>setTool('paint');
$('tool-erase').onclick=()=>setTool('erase');
$('tool-fill').onclick=()=>setTool('fill');
$('tool-restore').onclick=()=>setTool('restore');
$('tool-sample').onclick=()=>{sampleTarget='foreground';setTool('sample');};
$('btn-reset-camera').onclick=()=>{if(painting)stop();gpu.frame();};
const canvas=gpu.renderer.domElement;
const brushCursor=$('brush-cursor');
function updateBrushCursor(e){
 const local=tool==='weather'&&currentLayer()?.weather?.kind===6;
 if(busy||uvTab||temporaryOrbit||(!local&&!['paint','erase','restore'].includes(tool))){brushCursor.hidden=true;return;}
 const box=canvas.getBoundingClientRect();
 const distance=Math.max(.1,gpu.camera.position.distanceTo(aging?.hit?.point||strokeLastHit?.point||gpu.controls.target));
 const diameter=!local&&screenPainting()?screenBrushSize:Math.max(5,Math.min(box.height*2,(local?currentLayer().weather.radius:brushRadius)*box.height/(Math.tan(gpu.camera.fov*Math.PI/360)*distance)));
 brushCursor.hidden=false;
 brushCursor.style.cssText='left:'+(e.clientX-box.left)+'px;top:'+(e.clientY-box.top)+'px;width:'+diameter+'px;height:'+diameter+'px;--inner:'+Math.round(brushHardness*100)+'%';
 brushCursor.classList.toggle('erasing',tool==='erase');
}
canvas.addEventListener('pointerleave',()=>brushCursor.hidden=true);

function queueStrokeDabs(){
 if(paintRAF||!paintQueue.length)return;
 paintRAF=requestAnimationFrame(()=>{
   paintRAF=0;
   const layer=layers.find(l=>l.id===strokeLayerId);
   if(!layer||strokeMaskId&&!layer.masks.some(m=>m.id===strokeMaskId&&!isModifier(m.mask))||!strokeMaskId&&layer.paintMaskEnabled===false){paintQueue=[];return;}
   const batches=paintQueue.splice(0,128);
   gpu.paintDabs(layer,batches,tool==='erase',strokeRadius(),strokeBrush?.hardness??brushHardness,strokeBrush?.strength??brushStrength,{
     maskId:strokeMaskId,restore:tool==='restore',screenProjection:strokeScreen,
     brush:strokeBrush||workingBrush(),value:brushValue
   });
   // GPU uses the cached generator; painting invalidates only the affected
   // layer's output, not its baked maps nor generator settings.
   mark(layers.indexOf(layer),strokeMaskId?'maskPaint':'paint',strokeMaskId,false);
   if(paintQueue.length)queueStrokeDabs();
 });
}
function hitForEvent(e){
 return uvTab?gpu.pickUV(e.clientX,e.clientY):gpu.pick(e.clientX,e.clientY);
}
async function applyFill(layer,maskId,triangle){
 const mode=fillMode,value=brushValue;
 if(!Number.isInteger(triangle))return;
 try{
   if(['mesh','uv'].includes(mode)&&!gpu.fillRegions){
     beginOperation('Preparing fill regions','Analyzing connected mesh and UV regions…');
     try{await paintOpportunity();await gpu.prepareFillRegions(reportOperation);}
     finally{endOperation();}
   }
   if(gpu.fillRegion(layer,triangle,mode,value,maskId)){
     mark(layers.indexOf(layer),maskId?'maskPaint':'paint',maskId,false);
     renderLayers();
     status(fillModes.find(m=>m[0]===mode)[1]+' fill · '+Math.round(value*100)+'%'+(mode==='polygon'&&!gpu.model.polygonIds?' · triangulated mesh':''));
   }
 }catch(error){console.error(error);status('Fill failed · '+error.message);}
}
// One in-flight GPU update at a time. Sweep between the latest pointer hits
// and integrate elapsed time even when the brush is held still.
let aging=null;
function endAging(e){
 if(!aging||(e?.pointerId!=null&&aging.id!==e.pointerId))return;
 const stroke=aging;aging=null;
 // Include a quick drag that ended before the next animation frame.
 if(e?.type==='pointerup'&&stroke.event!==stroke.sample&&!busy&&stroke.layer===currentLayer()&&tool==='weather'){
  const hit=hitForEvent(e);
  if(hit)applyAging(stroke,hit,Math.max(1/120,(performance.now()-stroke.last)/1000));
 }
 if(canvas.hasPointerCapture(stroke.id))canvas.releasePointerCapture(stroke.id);
 if(!busy&&layers.includes(stroke.layer)){
  scheduleFinalize(80);renderLayers();renderProperties();status('Aged · '+stroke.layer.name);
 }
}
function applyAging(stroke,hit,seconds){
 const {layer}=stroke;
 const prev=stroke.hit,connect=prev&&prev.normal.dot(hit.normal)>.65&&prev.point.distanceTo(hit.point)<layer.weather.radius*6;
 gpu.weather.step(layer,6,hit,connect?prev:hit,Math.min(.25,seconds)*layer.weather.speed);
 gpu.markDirty(layers.indexOf(layer),{smart:false});
 gpu.compose(layers,true,true);refreshPreview();
}
async function advanceAging(stroke){
 if(stroke!==aging)return;
 const {layer,event}=stroke;
 if(busy||temporaryOrbit||tool!=='weather'||layer!==currentLayer()||layer.weather.kind!==6){endAging();return;}
 try{
  const now=performance.now(),seconds=Math.min(.25,Math.max(0,(now-stroke.last)/1000));
  stroke.last=now;
  const hit=stroke.event===stroke.sample?stroke.hit:hitForEvent(event);
  stroke.sample=event;
  if(hit){
   applyAging(stroke,hit,seconds);
   stroke.hit=hit;
   await gpu.waitForGPU();
  }else stroke.hit=null;
  if(stroke===aging)requestAnimationFrame(()=>advanceAging(stroke));
 }catch(error){endAging();status('Aging brush failed · '+error.message);console.error(error);}
}
function startAging(layer,e,hit){
 if(aging)return;
 clearTimeout(settleTimer);
 if(!gpu.smartMasks.has(layer.id)||gpu.dirtySmart.has(layer.id))gpu.compose(layers,false);
 canvas.setPointerCapture(e.pointerId);
 aging={layer,id:e.pointerId,event:e,sample:e,hit,last:performance.now()-1e3/60};
 status('Aging · '+layer.name+' · '+layer.weather.speed+' steps/s');
 void advanceAging(aging);
}
window.addEventListener('blur',()=>endAging());
for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,endAging);
async function runWeather(layer,kind,hit,count=1){
 if(busy||!gpu.maps.position)return;
 const batch=count>1||kind===7;
 if(batch)beginOperation('Simulating weathering','Preparing surface state…');
 try{
  if(!gpu.smartMasks.has(layer.id)||gpu.dirtySmart.has(layer.id))gpu.compose(layers,false);
  let impacts=null;
  if(kind===7||kind===4){
   reportOperation('Tracing metal fragments against the mesh…',.01);
   const s=weatherSettings(layer);
   impacts=await runMeshJob('bombard',{geometry:packGeometry(gpu.bakeGeometry,['position'],true),
    options:{seed:s.events,count:kind===7?s.shots:80,radius:s.fragment,speed:s.launch,shape:s.shape}});
   if(kind===7)count=Math.ceil(impacts.length/8);
  }
  for(let i=0;i<count;i++){
   gpu.weather.step(layer,kind,hit,hit,1,impacts?.slice(i*8,i*8+8));
   if(batch){reportOperation((kind===7?'Impact batch ':'Exposure ')+(i+1)+' / '+count,(i+1)/(count+1));await gpu.waitForGPU();await paintOpportunity();}
  }
  const index=layers.indexOf(layer);
  gpu.markDirty(index,{smart:false});
  if(batch){gpu.compose(layers,false);await gpu.waitForGPU();refreshPreview();}
  else mark(index,'paint');
  status('Weathering · '+layer.name+' · '+(impacts?impacts.length+' metal hits':layer.weather.events+' events'));
 }catch(e){status('Weathering failed · '+e.message);console.error(e);}
 finally{if(batch)endOperation();renderLayers();renderProperties();}
}
canvas.addEventListener('pointerdown',e=>{
 if(tool==='orbit'||temporaryOrbit||e.altKey||e.button!==0||busy||!gpu.maps.position)return;
 if(tool==='weather'){const hit=hitForEvent(e),layer=currentLayer();if(hit&&layer){
   if(weatherSettings(layer).kind===6)startAging(layer,e,hit);
   else void runWeather(layer,layer.weather.kind,hit);
  }return;}
 if(tool==='sample'){
   const hit=hitForEvent(e);
   if(hit?.uv){const color=gpu.sampleBaseColor(hit.uv);if(color){if(sampleTarget==='material')changeMaterialColor(color);else changeForegroundColor(color);colorPicker.remember(color);setTool(sampleReturnTool);status('Sampled '+color.toUpperCase());}}
   return;
 }
 const layer=currentLayer(),maskId=paintTarget==='effect'?selectedMaskId:null;
 if(!layer||paintTarget==='effect'&&!layer.masks.some(mask=>mask.id===maskId&&!isModifier(mask.mask)))return;
 if(!maskId&&layer.paintMaskEnabled===false){status('Add a paint mask before painting');return;}
 const projected=tool!=='fill'&&screenPainting();
 // A screen brush may start just outside the silhouette; its visible
 // footprint still affects the model. No CPU raycast is needed.
 const hit=projected?screenBrushHit(e,canvas.getBoundingClientRect()):hitForEvent(e);
 if(!hit)return;
 if(tool==='fill'){e.preventDefault();void applyFill(layer,maskId,hit.triangle);return;}
 painting=true;strokeScreen=projected;strokeLayerId=layer.id;strokeMaskId=maskId;
 strokeBrush=workingBrush();strokeDabIndex=0;strokeRaw=null;
 if(strokeScreen)gpu.beginScreenStroke();
 strokeLastHit=null;paintSeed++;
 gpu.beginPaintStroke(layer,maskId);
 canvas.setPointerCapture(e.pointerId);
 stroke(e,hit);updateBrushCursor(e);
 e.preventDefault();
});
// High-rate mice/tablets can emit many events between rendered frames.
 // Pick the newest point at most once per animation frame; spacedDabs fills
 // the intervening segment. Flush the last event on pointer release.
canvas.addEventListener('pointermove',e=>{
 updateBrushCursor(e);
 if(aging&&aging.id===e.pointerId)aging.event=e;
 if(!painting)return;
 pendingStrokeEvent=e;
 if(!strokeInputRAF)strokeInputRAF=requestAnimationFrame(()=>{
   strokeInputRAF=0;const ev=pendingStrokeEvent;pendingStrokeEvent=null;if(ev)stroke(ev);
 });
});
function stroke(e,existingHit=null,final=false){
 if(!painting)return;
 strokeRaw=e;
 const hit=existingHit||(strokeScreen?screenBrushHit(e,canvas.getBoundingClientRect()):hitForEvent(e));
 if(!hit)return;
 hit.pressure=strokePressure(e);
 const settings=strokeBrush||workingBrush();
 if(!final&&settings.smoothing>0&&strokeLastHit){
   hit.point.lerpVectors(strokeLastHit.point,hit.point,1-settings.smoothing);
   hit.normal.lerpVectors(strokeLastHit.normal,hit.normal,1-settings.smoothing).normalize();
 }
 const dabs=spacedDabs(strokeLastHit,hit,strokeRadius(),settings.spacing,{max:strokeScreen?96:48});
 if(dabs.length){
   paintQueue.push(...expandBrushDabs(dabs,settings,strokeRadius(),{
     seed:paintSeed,index:strokeDabIndex,previous:strokeLastHit,screen:strokeScreen
   }));
   strokeDabIndex+=dabs.length;queueStrokeDabs();
   strokeLastHit=hit;
 }
}
function stop(){
 if(!painting)return;
 if(strokeInputRAF)cancelAnimationFrame(strokeInputRAF);strokeInputRAF=0;
 if(pendingStrokeEvent)stroke(pendingStrokeEvent);pendingStrokeEvent=null;
 if(strokeBrush?.smoothing>0&&strokeRaw)stroke(strokeRaw,null,true);
 painting=false;
 try{
 if(paintRAF){cancelAnimationFrame(paintRAF);paintRAF=0;}
 if(paintQueue.length){
   const layer=layers.find(l=>l.id===strokeLayerId);
   if(layer){
     gpu.paintDabs(layer,paintQueue.splice(0),tool==='erase',strokeRadius(),strokeBrush?.hardness??brushHardness,strokeBrush?.strength??brushStrength,{
       maskId:strokeMaskId,restore:tool==='restore',screenProjection:strokeScreen,
       brush:strokeBrush||workingBrush(),value:brushValue
     });
     mark(layers.indexOf(layer),null,strokeMaskId,false);
   }
 }
 }finally{
  strokeLastHit=null;strokeLayerId=null;strokeMaskId=null;strokeScreen=false;strokeBrush=null;strokeRaw=null;gpu.endScreenStroke();
  scheduleFinalize(120);
 }
}
canvas.addEventListener('pointerup',e=>{stop(e);renderLayers();});
canvas.addEventListener('pointercancel',stop);
canvas.addEventListener('lostpointercapture',stop);

const uvDialog=$('uv-unwrap-dialog');
let uvController=null;
$('operation-cancel').onclick=()=>uvController?.abort();
$('uv-cancel').onclick=()=>uvDialog.close('cancel');
$('uv-keep').onclick=()=>uvDialog.close('keep');
$('uv-generate').onclick=()=>uvDialog.close('unwrap');
uvDialog.addEventListener('cancel',e=>{e.preventDefault();uvDialog.close('cancel');});
function chooseUVs(model,{importing=false}={}){
  const hasUV=model.geometry.getAttribute('uv')&&!model.missingUVs;
  const resolution=Number($('resolution').value)||gpu.size;
  $('uv-dialog-title').textContent=importing?'UVs for imported mesh':'Auto UV unwrap';
  $('uv-dialog-mesh').textContent=model.name+' · '+model.triangleCount.toLocaleString()+' triangles';
  $('uv-dialog-summary').textContent=hasUV
    ?(importing?'This mesh has existing UVs. Keep them, or generate a new packed layout.':'Generate a new packed UV layout for this mesh, replacing its existing UVs.')
    :'This mesh has missing or incomplete UVs. Auto unwrap is recommended to create a usable texture layout.';
  $('uv-dialog-resolution').textContent='The padding is calculated for the selected '+resolution+' px bake resolution. Islands are packed into a single 0–1 UV tile.';
  $('uv-keep').hidden=!importing;
  $('uv-keep').textContent=hasUV?'Keep existing UVs':model.geometry.getAttribute('uv')?'Keep incomplete UVs':'Import without UVs';
  const warning=$('uv-dialog-warning'),previousBake=!importing&&!!gpu.maps.position;
  warning.hidden=!previousBake;
  warning.textContent=previousBake?'Replacing UVs clears the existing baked maps, simulated weathering, painted masks and paint undo history. Material layers and their settings are kept, but UV-projected images may look different. Save your project first if you need to preserve the painted version.':'';
  return new Promise(resolve=>{
    uvDialog.returnValue='cancel';
    uvDialog.addEventListener('close',()=>resolve({choice:uvDialog.returnValue,options:{
      resolution,padding:Number($('uv-padding').value)
    }}),{once:true});
    uvDialog.showModal();
    // Keeping authored UVs, or canceling a destructive change, is the safe default.
    const focus=importing?(hasUV?'uv-keep':'uv-generate'):'uv-cancel';
    $(focus).focus();
  });
}
async function generateUVs(model,options){
  operation.begin('Auto UV unwrap','Preparing offline UV generator…');
  uvController=new AbortController();
  $('operation-cancel').hidden=false;
  try{
    await paintOpportunity();
    return await unwrapMesh(model,options,{onProgress:reportOperation,signal:uvController.signal});
  }finally{$('operation-cancel').hidden=true;uvController=null;}
}
function uvResultText(model){
  const stats=model.uvUnwrap;
  return stats?stats.chartCount.toLocaleString()+' UV island'+(stats.chartCount===1?'':'s')+
    (stats.invalidVertices?' · Some degenerate faces have no UV area':''):'';
}
async function installMesh(result,{previewUV=false}={}){
  reportOperation('Installing geometry · '+result.triangleCount.toLocaleString()+' triangles',.98);
  await paintOpportunity();
  gpu.setGeometry(result,{deferPresentation:true});
  for(const layer of layers)if(layer.weather)layer.weather.events=layer.weather.time=0;
  $('mesh-info').textContent=result.name+' · '+result.triangleCount.toLocaleString()+' tris · '+result.geometry.getAttribute('position').count.toLocaleString()+' vertices'+(result.meshCount>1?' · '+result.meshCount+' meshes':'');
  $('map-bake-status').textContent=previewUV?'New UV layout · Rebake mesh maps when ready':'Not baked · Open Mesh Maps to bake when ready';
  setTool('orbit',false);
  uvTab=previewUV;$('channel-view').value=previewUV?'uvLayout':'material';toggleView();
  reportOperation('Uploading geometry to GPU…',.99);
  await paintOpportunity();
  await gpu.presentGeometry();
  renderLayers();renderProperties();
}
async function useMesh(file){
  if(busy){status('Finish the current operation before importing another mesh.');return;}
  beginOperation('Importing mesh','Reading '+file.name+'…');
  try{
    await paintOpportunity();
    let result=await importMesh(file,message=>reportOperation(message));
    // Parse first so the choice reflects the actual mesh and its UV coverage.
    // The existing project stays untouched until the user accepts a choice.
    operation.end();
    const {choice,options}=await chooseUVs(result,{importing:true});
    if(choice==='cancel'){result.geometry.dispose();status('Import canceled · Previous mesh retained.');return;}
    if(choice==='unwrap'){
      const source=result;
      try{result=await generateUVs(source,options);}
      finally{source.geometry.dispose();}
    }else operation.begin('Importing mesh','Installing original geometry…');
    await installMesh(result,{previewUV:choice==='unwrap'});
    operation.update('Mesh imported',1);
    status('Mesh imported · '+(choice==='unwrap'?uvResultText(result)+' · ':result.missingUVs?'Incomplete UVs · Use Auto UV to unwrap later · ':'Original UVs kept · ')+'Bake mesh maps when ready.');
  }catch(error){
    if(error.message==='Mesh operation aborted')status('Import canceled · Previous mesh retained.');
    else{console.error(error);status('Import failed: '+error.message+' · Previous mesh retained if installation has not begun.');}
  }finally{gpu._deferPresentation=false;endOperation();}
}
$('btn-auto-uv').onclick=async()=>{
  if(busy||!gpu.model)return;
  // Do not touch the live geometry or baked/painted data before a successful
  // background result. Canceling or an xatlas error leaves the mesh intact.
  beginOperation('Auto UV unwrap','Preparing UV settings…');
  operation.end();
  try{
    const {choice,options}=await chooseUVs(gpu.model);
    if(choice!=='unwrap'){status('UV unwrap canceled · Existing UVs retained.');return;}
    const result=await generateUVs(gpu.model,options);
    await installMesh(result,{previewUV:true});
    status('Auto UV complete · '+uvResultText(result)+' · Bake mesh maps when ready.');
    operation.update('Auto UV complete',1);
  }catch(error){
    if(error.message==='Mesh operation aborted')status('UV unwrap canceled · Existing UVs retained.');
    else{console.error(error);status('UV unwrap failed: '+error.message);}
  }finally{gpu._deferPresentation=false;endOperation();}
};
$('btn-import').onclick=()=>{if(!busy)$('mesh-file').click();};
$('mesh-file').onchange=e=>{if(e.target.files[0])useMesh(e.target.files[0]);e.target.value='';};
const viewport=$('viewport');
viewport.addEventListener('dragenter',e=>{e.preventDefault();viewport.classList.add('dragging');});
viewport.addEventListener('dragover',e=>e.preventDefault());
viewport.addEventListener('dragleave',e=>{if(!viewport.contains(e.relatedTarget))viewport.classList.remove('dragging');});
viewport.addEventListener('drop',e=>{
  e.preventDefault();viewport.classList.remove('dragging');
  const file=e.dataTransfer.files[0];if(file)useMesh(file);
});
async function writeFile(name,bytes){
  if(desktop){
    const result=await desktop.saveFile(name,bytes);
    if(result.error)throw Error(result.error);
    if(result.canceled)return false;
  }else{
    const url=URL.createObjectURL(new Blob([bytes]));
    const link=document.createElement('a');link.download=name;link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  return true;
}
$('btn-export').onclick=async()=>{
  if(busy)return;
  busy=true;status('Encoding material and baked maps…');
  try{
    if(gpu.interactive||gpu.dirtyChannels.size)gpu.compose(layers,false);
    const maps=await gpu.exportMaps();
    const archive=zipSync(maps,{level:4});
    const base=(gpu.model?.name||'Peent3D').replace(/\.[^.]+$/,'').replace(/[^a-z0-9_-]/gi,'_');
    if(await writeFile(base+'_Maps.zip',archive))status('Exported '+Object.keys(maps).length+' maps to ZIP');
    else status('Export canceled');
  }catch(error){console.error(error);status('Export failed: '+error.message);}
  finally{busy=false;}
};
async function projectData(){
  const model=gpu.model;
  const cache=await gpu.captureProjectCache((message,fraction)=>reportOperation(message,.05+.78*fraction));
  return {
    format:'peent3d',version:3,name:model.name,resolution:gpu.size,
    samples:gpu.sampleCount,distance:gpu.rayDistance,seamFixEnabled:gpu.seamFixEnabled,seamFixWidth:gpu.seamFixWidth,layers,
    model:{...model,geometry:packGeometry(model.geometry,undefined,true),polygonIds:model.polygonIds?.slice()||null},
    baked:!!cache,cache
  };
}
$('btn-project').onclick=async()=>{
  if(busy)return;
  if(painting)stop();
  beginOperation('Saving project','Preparing exact geometry and map snapshot…');
  try{
    await paintOpportunity();
    const data=await projectData();
    reportOperation('Compressing project in background…',.85);
    const binary=await encodeProject(data,message=>reportOperation(message,.88));
    reportOperation('Writing project archive…',.98);
    const name=(gpu.model?.name||'Untitled').replace(/\.[^.]+$/,'')+'.peent';
    if(await writeFile(name,binary))status(data.baked?'Project saved · mesh maps embedded':'Project saved · unbaked mesh');
    else status('Save canceled');
  }catch(error){console.error(error);status('Project save error: '+error.message);}
  finally{endOperation();}
};
$('btn-load').onclick=()=>{if(!busy)$('project-file').click();};
$('project-file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file||busy)return;
  beginOperation('Opening project','Decoding project in background…');
  try{
    await paintOpportunity();
    const {model:result,project:data}=await importProject(file,message=>reportOperation(message));
    reportOperation('Installing project geometry…',.12);
    await paintOpportunity();
    gpu.setGeometry(result,{deferPresentation:true});
    layers=data.layers.map(l=>newLayer(l));
    nextMaskId=Math.max(nextMaskId,...layers.flatMap(l=>l.masks.map(m=>Number(m.id.split('-').at(-1))||0)))+1;
    nextId=Math.max(nextId,...layers.map(l=>Number(l.id.split('-').at(-1))||0))+1;
    selected=layers.at(-1)?.id;expandedLayers.add(selected);selectedMaskId=layers.at(-1)?.masks?.[0]?.id;propertyContext='material';paintTarget='layer';setTool('orbit',false);
    gpu.layers=layers;
    gpu.clearLayerImages();
    for(const layer of layers)if(Object.keys(layerTextureMaps(layer)).length)await gpu.setLayerImage(layer);
    $('resolution').value=data.resolution;
    $('samples').value=data.samples;
    $('ray-distance').value=data.distance;
    gpu.setResolution(data.resolution);
    gpu.sampleCount=data.samples;
    gpu.rayDistance=data.distance;
    if(typeof data.seamFixEnabled==='boolean')gpu.seamFixEnabled=data.seamFixEnabled;
    if(Number.isFinite(data.seamFixWidth))gpu.seamFixWidth=data.seamFixWidth;
    if(data.version===3&&data.cache){
      await gpu.restoreProjectCache(data.cache,(message,fraction)=>reportOperation(message,.15+.84*fraction));
      $('map-bake-status').textContent='✓ Saved mesh maps restored at '+gpu.size+'px';
      if($('channel-view').value==='uvLayout')$('channel-view').value='material';
      await gpu.waitForGPU();
    }else if(data.version<3&&(data.version===1||data.baked!==false)){
      reportOperation('Legacy project has no stored maps · baking once…',.15);
      await gpu.bake((message,fraction)=>reportOperation(message,.15+.80*fraction));
      $('map-bake-status').textContent='✓ Mesh maps baked at '+gpu.size+'px · '+gpu.sampleCount+' ray samples';
      reportOperation('Restoring painted masks…',.95);
      await paintOpportunity();
      await gpu.restorePaintMasks(data.paintMasks);
      if($('channel-view').value==='uvLayout')$('channel-view').value='material';
      await gpu.waitForGPU();
    }else{
      $('map-bake-status').textContent='Not baked · Open Mesh Maps to bake when ready';
      uvTab=false;$('channel-view').value='material';toggleView();
      reportOperation('Uploading indexed project geometry…',.9);
      await paintOpportunity();
      await gpu.presentGeometry();
    }
    $('mesh-info').textContent=result.name+' · '+result.triangleCount+' tris';
    renderLayers();renderProperties();refreshPreview();status('Project loaded');
  }catch(error){console.error(error);status('Open project failed: '+error.message);}
  finally{gpu._deferPresentation=false;endOperation();}
};
function temporaryNavigation(active){
 if(tool==='orbit'||uvTab)return;
 if(active&&painting)stop();
 temporaryOrbit=active;gpu.controls.enabled=active;brushCursor.hidden=true;
 canvas.style.cursor=active?'grab':'crosshair';
}
window.addEventListener('keyup',e=>{if(e.key==='Alt')temporaryNavigation(false);});
window.addEventListener('blur',()=>{if(painting)stop();temporaryNavigation(false);});
canvas.addEventListener('pointerdown',e=>{if(e.altKey&&!busy&&!uvTab)temporaryNavigation(true);},true);
canvas.addEventListener('pointerup',e=>{if(!e.altKey)temporaryNavigation(false);});
window.addEventListener('keydown',e=>{
  if(busy||brushWorkshop.isOpen||lighting.isOpen||textureSet.isOpen)return;
  if(e.key==='Alt'&&!e.ctrlKey){e.preventDefault();temporaryNavigation(true);return;}
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||colorPicker.isOpen)return;
  if(e.ctrlKey&&e.key.toLowerCase()==='z'){
   e.preventDefault();
   const changed=e.shiftKey?gpu.redoPaint():gpu.undoPaint();
   if(changed){mark(Math.max(0,layers.findIndex(l=>l.id===selected)),'paint',null,false);renderLayers();}
   return;
 }
 if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();$('btn-project').click();}
  if(e.ctrlKey&&e.key.toLowerCase()==='o'){e.preventDefault();$('btn-import').click();}
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape'&&tool==='sample'){setTool(sampleReturnTool);return;}
  if(e.key==='['||e.key===']'){
   e.preventDefault();const factor=e.key===']'?1.2:1/1.2;
   if(screenPainting())screenBrushSize=Math.max(4,Math.min(600,Math.round(screenBrushSize*factor)));
   else brushRadius=Math.max(.005,Math.min(.6,Math.round(brushRadius*factor*200)/200));
   renderQuickToolbar();return;
  }
  if(e.key.toLowerCase()==='x'&&tool==='fill'){brushValue=brushValue===0?1:0;renderQuickToolbar();return;}
  if(e.key.toLowerCase()==='x'&&['paint','erase'].includes(tool)){setTool(tool==='erase'?'paint':'erase');return;}
  if(e.key.toLowerCase()==='c'){$('quick-material').querySelector('.color-button')?.click();return;}
  if(e.key.toLowerCase()==='n'){newColorPaintLayer();return;}
  if(e.key.toLowerCase()==='i'){sampleTarget='foreground';setTool('sample');}
  if(e.key.toLowerCase()==='b')setTool('paint');
  if(e.key.toLowerCase()==='e')setTool('erase');
  if(e.key.toLowerCase()==='g')setTool('fill');
 if(e.key.toLowerCase()==='r')setTool('restore');
  if(e.key.toLowerCase()==='v')setTool('orbit');
  if(e.key.toLowerCase()==='f'){if(painting)stop();gpu.frame();}
});
renderLayers();renderProperties();refreshPreview();
initializeWorkspace();
if(new URLSearchParams(location.search).get('smoke')==='1'){
  $('resolution').value='256';
  $('samples').value='8';
  let bakeCalls=0;const originalBake=gpu.bake.bind(gpu);gpu.bake=(...args)=>{bakeCalls++;return originalBake(...args);};
  window.__peentProjectState=()=>({bakeCalls,bakedMaps:Object.keys(gpu.maps),uv:Array.from(gpu.bakeGeometry?.getAttribute('uv')?.array||[]),cacheReady:!!gpu.features&&!!gpu.runoff&&!!gpu.uvSeams});
  window.__peentLightingState=()=>({source:gpu.lightingSettings?.source,intensity:gpu.scene.environmentIntensity,rotation:gpu.scene.environmentRotation.y,background:!!gpu.scene.background,environment:!!gpu.scene.environment,classic:gpu.classicLights.some(l=>l.visible),exposure:gpu.renderer.toneMappingExposure});
  window.__peentViewportPixels=()=>{
    gpu._renderView();const gl=gpu.renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
    const pixels=new Uint8Array(4*5);
    for(let i=0;i<5;i++)gl.readPixels(Math.floor(w/2+(i-2)*w*.04),Math.floor(h/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels.subarray(i*4,i*4+4));
    return Array.from(pixels);
  };
  window.__peentTestCamera=(position,target=[0,0,0])=>{
    gpu.camera.position.fromArray(position);gpu.controls.target.fromArray(target);gpu.controls.update();
    gpu.camera.updateMatrixWorld(true);gpu._needsRender=true;
  };
  window.__peentProjectPoint=(point)=>{
    gpu.camera.updateMatrixWorld(true);
    const p=new THREE.Vector3().fromArray(point).project(gpu.camera),box=canvas.getBoundingClientRect();
    return [box.left+(p.x+1)*box.width/2,box.top+(1-p.y)*box.height/2];
  };
  window.__peentPick3D=(x,y)=>{const hit=gpu.pick(x,y);return hit?.uv?.toArray()??null;};
  window.__peentReadPaintPixel=(u,v,effect=false)=>{
    const rt=effect?gpu.effectPaintMasks.get(selectedMaskId):gpu.paintMasks.get(selected);
    if(!rt)throw Error('Missing test paint mask');
    const pixels=new Uint8Array(4);
    gpu.renderer.readRenderTargetPixels(rt,Math.min(rt.width-1,Math.max(0,Math.floor(rt.width*u))),Math.min(rt.height-1,Math.max(0,Math.floor(rt.height*v))),1,1,pixels);
    return Array.from(pixels);
  };
  window.__peentWeatherPixel=(key,u,v)=>{
   const rt=gpu.weather.states.get(selected)?.[key];if(!rt)return null;
   const pixels=new Uint16Array(4);gpu.renderer.readRenderTargetPixels(rt,Math.floor(rt.width*u),Math.floor(rt.height*v),1,1,pixels);
   return Array.from(pixels,THREE.DataUtils.fromHalfFloat);
  };
  window.__peentReadMaterialPixel=(name,u,v)=>{
    const rt=(!gpu.interactive&&gpu.padded[name])||(name==='normal'?gpu.normalResult:gpu.composites.at(-1)?.[name]);
    if(!rt)throw Error('Missing material channel '+name);
    const byte=rt.texture.type===THREE.UnsignedByteType,pixels=byte?new Uint8Array(4):new Uint16Array(4);
    gpu.renderer.readRenderTargetPixels(rt,Math.min(rt.width-1,Math.max(0,Math.floor(rt.width*u))),Math.min(rt.height-1,Math.max(0,Math.floor(rt.height*v))),1,1,pixels);
    return Array.from(pixels,byte?n=>n/255:THREE.DataUtils.fromHalfFloat);
  };
  window.__peentTextureLayer=()=>({id:currentLayer()?.id,projection:currentLayer()?.projection,scale:currentLayer()?.scale,textureMaps:currentLayer()?.textureMaps,normalYFlip:currentLayer()?.normalYFlip,normalStrength:currentLayer()?.normalStrength});
  window.__peentReadBakedPixel=(name,u,v,threshold=null)=>{
    const rt=name==='edges'&&threshold!==null?gpu._edgeMap(threshold):gpu.maps[name];
    if(!rt)throw Error('Missing test map '+name);
    const byte=rt.texture.type===THREE.UnsignedByteType;
    const pixels=byte?new Uint8Array(4):new Uint16Array(4);
    gpu.renderer.readRenderTargetPixels(rt,
      Math.min(rt.width-1,Math.max(0,Math.floor(rt.width*u))),
      Math.min(rt.height-1,Math.max(0,Math.floor(rt.height*v))),1,1,pixels);
    return Array.from(pixels,byte?n=>n/255:THREE.DataUtils.fromHalfFloat);
  };
}
gpu.setGeometry(createDemoMesh({deferAnalysis:true}));
$('mesh-info').textContent=gpu.model.name+' · '+gpu.model.triangleCount.toLocaleString()+' tris';
// Restore the local sky before initial mesh-map GPU work starts.
beginOperation('Environment lighting','Loading viewport lighting…');
lighting.initialize().catch(error=>console.warn('Lighting initialization:',error)).finally(()=>{endOperation();bake();});
