import './style.css';
import * as THREE from 'three';
import {zipSync,gzipSync,strToU8} from 'fflate';
import {PeentGPU} from './gpu.js';
import {createDemoMesh} from './geometry.js';
import {importMesh,importProject} from './worker-client.js';
import {createOperationProgress} from './operation-progress.js';
import {createMaskPresetBrowser,renderPresetThumbnail} from './mask-preset-browser.js';
import {createMaterialBrowser} from './material-browser.js';
import {BRUSH_PRESETS,findBrushPreset,spacedDabs,strokePressure} from './brush-presets.js';

const $=id=>document.getElementById(id);
const masks=[
 ['Full surface',0],['Edge wear · convex',1],['Cavities · concave',2],
 ['Ambient occlusion',3],['Upper height',4],['Lower height',5],
 ['Thin parts',6],['Organic grunge',7],['Gravity streaks',8],
 ['Leaks / drips',9],['Rust / oxidation',10],['Settled dust',11],
 ['Natural scratches',12],['Signed mean curvature',13]
];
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
 13:'Cotangent-weighted signed mean curvature on welded 3D vertices. Choose convex, concave, both or signed regions; smoothing is UV-seam independent.'
};
const PARAM_DEFAULTS=Object.freeze({
 roughness:.58,metallic:0,height:0,opacity:1,scale:3,variation:.08,
 contrast:1.5,breakup:.12,breakupScale:1,breakupHardness:.58,breakupPosition:.53,breakupWidth:.60,edgeDistance:.038,angleThreshold:180,
 softness:.36,density:.38,length:.85,width:.035,direction:25,
 gravity:1,cavity:.65,aoProtect:.35,topBias:.74,seed:0,
 meanCurvatureRegion:0,meanCurvatureSmoothing:.5,meanCurvatureCutoff:.12,meanCurvatureIntensity:2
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
 13:{angleThreshold:180,contrast:1,breakup:0,meanCurvatureRegion:0,meanCurvatureSmoothing:.5,meanCurvatureCutoff:.12,meanCurvatureIntensity:2}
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
 'meanCurvatureRegion','meanCurvatureSmoothing','meanCurvatureCutoff','meanCurvatureIntensity'];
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
  projection:'triplanar',mask,imageData:null,visible:true,blendMode:'normal',
  seed:Math.random()*100,...partial
 };
 if(Array.isArray(partial.masks))normalizeLayerMasks(layer);
 else {
   const maskParams={...partial};delete maskParams.opacity;
   layer.masks=[createMaskEntry(mask,maskParams,!!partial.id&&partial.id.startsWith('layer-')&&partial.masks===undefined)];
 }
 return layer;
}
let layers=[newLayer(presets[0]),newLayer(presets[1]),newLayer(presets[2]),newLayer(presets[3])];
let selected=layers.at(-1)?.id;
let selectedMaskId=layers.at(-1)?.masks?.[0]?.id;
let tool='orbit',uvTab=false,painting=false,lastPaintPoint=null;
let paintTarget='layer',strokeLayerId=null,strokeMaskId=null,strokeLastHit=null;
let paintQueue=[],paintRAF=0,paintSeed=0;
let brushPreset='soft',brushShape=0,brushRadius=.17,brushHardness=.17,brushStrength=.48;
let brushGrain=0,brushSpacing=.23,brushJitter=0;
const BRUSH_DEFAULTS={brushRadius:.17,brushHardness:.17,brushStrength:.48,
 brushGrain:0,brushSpacing:.23,brushJitter:0};
let scheduled=false,busy=false,settleTimer=null,sliderDragging=0;
const PREVIEW_SETTLE_MS=210;
const channelForField={color:'baseColor',roughness:'roughness',metallic:'metalness',height:'height'};
const materialFields=new Set(['color','roughness','metallic','height','opacity','visible','name','projection','variation','blendMode','paint']);
let imageTarget=null;
const imageFile=document.createElement('input');
imageFile.type='file';imageFile.accept='image/png,image/jpeg,image/webp';imageFile.hidden=true;
document.body.append(imageFile);
imageFile.addEventListener('change',async()=>{
 const file=imageFile.files?.[0];imageFile.value='';
 const layer=layers.find(l=>l.id===imageTarget);
 if(!file||!layer)return;
 if(file.size>16*1024*1024){status('Image exceeds 16 MiB');return;}
 try{
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});
  layer.imageData=data;layer.color='#ffffff';await gpu.setLayerImage(layer);
  mark(layers.indexOf(layer));renderLayers();renderProperties();status('Loaded image fill: '+file.name);
 }catch(error){status('Image import failed: '+error.message);}
});
let gpu;
try{
 gpu=new PeentGPU($('viewport'));
 if(!gpu.renderer.capabilities.isWebGL2)throw Error('WebGL2 is required for GPU mesh-map baking.');
 $('gpu-info').textContent='GPU · '+gpu.gpuName;
}catch(error){$('viewport').textContent='GPU initialization failed: '+error.message;throw error;}
gpu.layers=layers;
const materialBrowser=createMaterialBrowser({
 starterLayers:presets,
 getLayers:()=>layers,
 getSelectedLayer:()=>currentLayer(),
 makeLayer:partial=>newLayer(partial),
 onApply:async(fresh,mode,recipe)=>{
   if(busy)throw Error('Finish the current operation first.');
   if(mode==='replace')layers=fresh;
   else layers.push(...fresh);
   gpu.layers=layers;
   gpu.clearLayerImages();
   for(const layer of layers)if(layer.imageData)await gpu.setLayerImage(layer);
   selected=fresh.at(-1)?.id||layers.at(-1)?.id;expandedLayers.add(selected);
   selectedMaskId=currentLayer()?.masks?.[0]?.id;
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
   if(mode==='replace')layer.masks=effects;
   else layer.masks.push(...effects);
   selectedMaskId=effects[0]?.id||layer.masks[0]?.id;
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
  clearTimeout(settleTimer);
  if(paintRAF)cancelAnimationFrame(paintRAF);
  paintRAF=0;paintQueue=[];painting=false;
  for(const panel of operationPanels)panel.inert=true;
  operation.begin(name,message);
  status(message);
}
function reportOperation(message,fraction){
  operation.update(message,fraction);
  status(message);
}
function endOperation(){
  operation.end();
  for(const panel of operationPanels)panel.inert=false;
  busy=false;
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
 gpu.controls.enabled=tool==='orbit'&&!uvTab;
}
function button(text,click,className=''){
 const b=document.createElement('button');b.textContent=text;
 if(className)b.className=className;
 b.addEventListener('click',click);return b;
}
const expandedLayers=new Set([selected]);
function renderLayers(){
 const root=$('layer-list');root.replaceChildren();
 for(let i=layers.length-1;i>=0;i--){
   const layer=layers[i];
   const row=document.createElement('div');
   row.className='layer'+(layer.id===selected?' selected':'');
   row.dataset.layerId=layer.id;
   const expand=button(expandedLayers.has(layer.id)?'▾':'▸',e=>{
     e.stopPropagation();
     if(expandedLayers.has(layer.id))expandedLayers.delete(layer.id);
     else expandedLayers.add(layer.id);
     renderLayers();
   });expand.className='layer-expand';expand.title='Expand masks';
   const eye=button(layer.visible?'◉':'○',e=>{e.stopPropagation();layer.visible=!layer.visible;mark(i,'visible');renderLayers();});
   eye.className='eye';eye.title=layer.visible?'Hide layer':'Show layer';
   const swatch=document.createElement('span');swatch.className='swatch';swatch.style.background=layer.color;
   const label=document.createElement('span');label.className='label';label.textContent=layer.name;
   const blend=document.createElement('select');blend.className='layer-blend';blend.title='Layer blending mode';
   for(const [text,value] of LAYER_BLENDS){
     const opt=document.createElement('option');opt.value=value;opt.textContent=text;
     blend.append(opt);
   }
   blend.value=layer.blendMode||'normal';
   blend.addEventListener('click',e=>e.stopPropagation());
   blend.addEventListener('change',e=>{e.stopPropagation();layer.blendMode=blend.value;mark(i,'blendMode');});
   const opacity=document.createElement('input');opacity.className='layer-opacity';
   opacity.type='number';opacity.min='0';opacity.max='100';opacity.step='1';
   opacity.value=String(Math.round((layer.opacity??1)*100));opacity.title='Layer opacity in percent';
   opacity.addEventListener('click',e=>e.stopPropagation());
   opacity.addEventListener('change',e=>{
     e.stopPropagation();layer.opacity=Math.max(0,Math.min(1,Number(opacity.value)/100));
     opacity.value=String(Math.round(layer.opacity*100));mark(i,'opacity');
   });
   const info=document.createElement('div');info.className='layer-meta';
   info.append(label,blend,opacity);
   row.append(expand,eye,swatch,info);
   row.addEventListener('click',()=>{
     selected=layer.id;selectedMaskId=layer.masks[0]?.id;
     paintTarget='layer';if(tool==='restore')setTool('paint');gpu.selectedLayerId=selected;
     expandedLayers.add(layer.id);renderLayers();renderProperties();refreshPreview();
   });
   root.append(row);
   if(!expandedLayers.has(layer.id))continue;
   const painted=document.createElement('div');
   painted.className='layer-mask-row'+(selected===layer.id&&paintTarget==='layer'?' selected':'');
   const paintIcon=document.createElement('span');paintIcon.className='mask-glyph';paintIcon.textContent='◩';
   const paintedText=document.createElement('span');paintedText.textContent='Painted layer mask';
   painted.append(paintIcon,paintedText);
   painted.addEventListener('click',()=>{selected=layer.id;paintTarget='layer';if(tool==='restore')setTool('paint');renderLayers();renderProperties();refreshPreview();});
   root.append(painted);
   for(const mask of layer.masks){
     const maskRow=document.createElement('div');
     maskRow.className='layer-mask-row smart-mask-row'+(selected===layer.id&&selectedMaskId===mask.id&&paintTarget==='effect'?' selected':'');
     maskRow.dataset.maskId=mask.id;
     const toggle=button(mask.enabled===false?'○':'◉',e=>{
       e.stopPropagation();mask.enabled=mask.enabled===false;
       mark(i,null,mask.id,false);renderLayers();
     });
     toggle.className='eye';toggle.title='Toggle generator';
     const icon=document.createElement('canvas');icon.className='mask-preview-thumb';
     icon.width=72;icon.height=48;
     renderPresetThumbnail(icon,{id:mask.id,name:mask.mask,masks:[mask]});
     const name=document.createElement('span');name.className='mask-row-name';
     name.textContent=masks.find(m=>m[1]===mask.mask)?.[0]||'Smart mask';
     const mode=document.createElement('small');mode.textContent=(mask.combine||'multiply')+' · '+Math.round((mask.opacity??1)*100)+'%';
     maskRow.append(toggle,icon,name,mode);
     maskRow.addEventListener('click',()=>{
       selected=layer.id;selectedMaskId=mask.id;paintTarget='effect';
       gpu.selectedLayerId=selected;renderLayers();renderProperties();refreshPreview();
     });
     root.append(maskRow);
   }
 }
}
function numericControl({name,value,min,max,step,defaultValue,onChange}){
 const wrap=document.createElement('div');wrap.className='number-control';
 const label=document.createElement('label');label.textContent=name;label.title=name;
 const slider=document.createElement('input');slider.type='range';slider.min=min;slider.max=max;slider.step=step;
 slider.title=name;
 const number=document.createElement('input');number.type='number';number.min=min;number.max=max;number.step=step;
 number.title='Type an exact value';number.setAttribute('aria-label',name+' numeric value');
 const reset=button('↺',()=>set(defaultValue),'reset');reset.title='Reset '+name+' to default';reset.setAttribute('aria-label','Reset '+name);
 const decimals=String(step).includes('.')?String(step).split('.')[1].length:0;
 const clamp=v=>Math.max(min,Math.min(max,Math.round(v/step)*step));
 function set(v){
   const parsed=Number(v);
   if(!Number.isFinite(parsed)){number.value=String(value);return;}
   value=clamp(parsed);
   const display=Number(value.toFixed(Math.min(decimals,6)));
   slider.value=String(display);number.value=String(display);
   onChange(display);
 }
 slider.value=String(value);number.value=String(value);
 slider.addEventListener('pointerdown',()=>{
   sliderDragging++;
   clearTimeout(settleTimer);
 });
 const finishDrag=()=>{
   if(sliderDragging>0)sliderDragging--;
   scheduleFinalize(90);
 };
 slider.addEventListener('pointerup',finishDrag);
 slider.addEventListener('pointercancel',finishDrag);
 slider.addEventListener('input',()=>set(slider.value));
 number.addEventListener('change',()=>set(number.value));
 number.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();number.blur();}});
 wrap.append(label,slider,number,reset);
 return wrap;
}
function renderProperties(){
 const root=$('layer-properties');root.replaceChildren();
 const layer=currentLayer();
 if(!layer){root.textContent='Select a layer';return;}
 normalizeLayerMasksIfMissing(layer);
 const index=()=>layers.indexOf(layer);
 let effect=layer.masks.find(e=>e.id===selectedMaskId)||layer.masks[0];
 if(effect)selectedMaskId=effect.id;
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
   const input=document.createElement('input');input.type='color';input.value=layer.color;
   row('Color',input,v=>{layer.color=v;mark(index(),'color');renderLayers();});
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
 section('Material');
 textInput('Name','name');colorInput();
 slider('Roughness','roughness',0,1,.01);
 slider('Metallic','metallic',0,1,.01);
 slider('Relief height','height',-.45,.45,.005);
 slider('Opacity','opacity',0,1,.01);
 dropdown('Layer blend','blendMode',LAYER_BLENDS,layer,()=>renderLayers(),false);
 section('Projection & detail');
 const imageRow=document.createElement('div');imageRow.className='property-actions';
 imageRow.append(button(layer.imageData?'Replace image':'Load image',()=>{imageTarget=layer.id;imageFile.click();}),
   button('Clear image',()=>{layer.imageData=null;gpu.setLayerImage(layer).then(()=>mark(index()));renderProperties();}));
 root.append(imageRow);
 dropdown('Projection','projection',[['Triplanar','triplanar'],['UV','uv']]);
 slider('Pattern scale','scale',.1,20,.1);
 slider('Variation','variation',0,1,.01);
 section('Smart mask stack');
 const seamRow=document.createElement('div');seamRow.className='seam-fix-row';
 const seamToggle=document.createElement('input');seamToggle.type='checkbox';
 seamToggle.id='seam-fix-enabled';seamToggle.checked=gpu.seamFixEnabled;
 const seamLabel=document.createElement('label');seamLabel.htmlFor='seam-fix-enabled';
 seamLabel.textContent='Fix UV island seams in smart masks';
 seamRow.append(seamToggle,seamLabel);
 const updateSeams=()=>{
   for(let i=0;i<layers.length;i++)gpu.markDirty(i,{smart:true,effectChanged:false});
   mark(0,null,null,false);
 };
 seamToggle.addEventListener('change',()=>{gpu.seamFixEnabled=seamToggle.checked;updateSeams();});
 root.append(seamRow);
 root.append(numericControl({
   name:'Seam blend width (px)',value:gpu.seamFixWidth,min:1,max:12,
   step:.5,defaultValue:3.5,
   onChange:value=>{gpu.seamFixWidth=value;updateSeams();}
 }));
 const seamHint=document.createElement('p');seamHint.className='property-help';
 seamHint.textContent='Matches 3D-welded mesh edges across separate UV islands, then blends the final procedural mask across both sides. Different mesh objects are never joined.';
 root.append(seamHint);
 const addRow=document.createElement('div');addRow.className='mask-add-row';
 const addSelect=document.createElement('select');addSelect.id='mask-add-type';
 addSelect.setAttribute('aria-label','Add smart mask generator');
 for(const [name,value] of masks){
   const option=document.createElement('option');option.value=String(value);option.textContent=name;
   if(value===1)option.selected=true;
   addSelect.append(option);
 }
 const add=button('＋ Mask',()=>{
   const created=createMaskEntry(Number(addSelect.value));
   layer.masks.push(created);selectedMaskId=created.id;paintTarget='effect';expandedLayers.add(layer.id);
   mark(index(),null,created.id);renderProperties();renderLayers();
 });
 const browse=button('▦ Presets',()=>maskPresetBrowser.open());
 browse.id='btn-browse-masks';browse.title='Browse smart-mask preset library';
 add.id='btn-add-smart-mask';addRow.append(addSelect,add,browse);root.append(addRow);
 const list=document.createElement('div');list.className='mask-stack';
 for(let i=0;i<layer.masks.length;i++){
   const mask=layer.masks[i];
   const item=document.createElement('div');
   item.className='mask-stack-item'+(mask.id===selectedMaskId?' selected':'');
   const toggle=button(mask.enabled===false?'○':'◉',e=>{
     e.stopPropagation();mask.enabled=mask.enabled===false;
     mark(index(),null,mask.id,false);renderProperties();
   });toggle.title='Enable or disable mask';
   const label=button((i+1)+'. '+(masks.find(m=>m[1]===mask.mask)?.[0]||'Mask'),()=>{
     selectedMaskId=mask.id;paintTarget='effect';renderProperties();renderLayers();
   });label.className='mask-name';
   item.append(toggle,label);list.append(item);
 }
 root.append(list);
 if(effect){
   const actions=document.createElement('div');actions.className='property-actions';
   const at=layer.masks.indexOf(effect);
   actions.append(
     button('↑',()=>{if(at<1)return;[layer.masks[at-1],layer.masks[at]]=[layer.masks[at],layer.masks[at-1]];mark(index(),null,effect.id,false);renderProperties();}),
     button('↓',()=>{if(at>=layer.masks.length-1)return;[layer.masks[at+1],layer.masks[at]]=[layer.masks[at],layer.masks[at+1]];mark(index(),null,effect.id,false);renderProperties();}),
     button('− Remove',()=>{layer.masks.splice(at,1);selectedMaskId=layer.masks[Math.min(at,layer.masks.length-1)]?.id;
       mark(index(),null,null,false);renderProperties();renderLayers();})
   );root.append(actions);
   dropdown('Generator','mask',masks,effect,()=>{
     const id=effect.id,enabled=effect.enabled,combine=effect.combine,opacity=effect.opacity;
     Object.assign(effect,createMaskEntry(effect.mask));
     effect.id=id;effect.enabled=enabled;effect.combine=combine;effect.opacity=opacity;
     renderProperties();renderLayers();
   });
   const description=document.createElement('p');description.className='mask-description';
   description.textContent=maskDescription[effect.mask]||'';root.append(description);
   dropdown('Combine','combine',[
     ['Replace','replace'],['Multiply','multiply'],['Add','add'],
     ['Subtract','subtract'],['Max','max'],['Min','min'],
     ['Screen','screen'],['Overlay','overlay'],['Difference','difference'],
     ['Darken','darken'],['Lighten','lighten']
   ],effect,null,false);
   slider('Mask opacity','opacity',0,1,.01,effect,false);
   // Edge types use minimum geometric dihedral angle. Other generators
   // use maximum surface tilt measured from world up (180° = unrestricted).
   slider('Angle threshold','angleThreshold',0,180,1,effect);
   const angleHelp=document.createElement('p');angleHelp.className='property-help';
   angleHelp.textContent=[8,9].includes(effect.mask)
     ?'Sources are always physical upper edges/ledges. Minimum edge angle; 180° means no angle filtering for legacy projects.'
     :EDGE_ANGLE_TYPES.has(effect.mask)
     ?'Minimum face-to-face angle for real convex/concave geometry. UV seams and coplanar edges are ignored.'
     :'Maximum permitted surface angle from upward. 180° means unrestricted.';
   root.append(angleHelp);
   if(effect.mask!==0){
     slider('Mask scale','scale',.1,20,.1,effect);
     slider('Noise seed','seed',0,999,1,effect);
     slider('Contrast','contrast',.2,8,.05,effect);
     if([1,2,3,4,5,6,7,10,11,13].includes(effect.mask)){
       slider(effect.mask===1?'Breakup intensity':'Grunge intensity','breakup',0,1,.01,effect);
       slider('Breakup hardness','breakupHardness',0,1,.01,effect);
       slider('Grunge scale','breakupScale',.2,8,.1,effect);
       if(effect.mask===1){
         slider('Breakup position','breakupPosition',0,1,.01,effect);
         slider('Breakup band width','breakupWidth',.01,2,.01,effect);
         const bandHelp=document.createElement('p');bandHelp.className='property-help';
         bandHelp.textContent='Position 0 = unworn surface, 1 = physical edge. Set Position to 1 to chip right into the 100% worn edge core. Band width up to 2 can cover the full edge-to-surface transition; existing defaults keep the core intact.';
         root.append(bandHelp);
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
         root.append(help);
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
 }else{
   const empty=document.createElement('p');empty.className='mask-description';
   empty.textContent='No smart masks: this material fills the entire surface. Add a mask to limit its coverage.';
   root.append(empty);
 }
 const hint=document.createElement('p');hint.className='property-help';
 hint.textContent='Mask effects combine in listed order, then the painted mask is applied. Each generator has independent settings and can be reordered.';
 root.append(hint);
 section('Mask painting');
 const paintMode=document.createElement('div');paintMode.className='paint-target-tabs';
 const layerPaint=button('◩ Layer mask',()=>{
   paintTarget='layer';renderLayers();renderProperties();
 });layerPaint.id='paint-target-layer';
 const smartPaint=button('◈ Selected smart mask',()=>{
   if(!effect){status('Select a smart mask to paint');return;}
   paintTarget='effect';renderLayers();renderProperties();
 });smartPaint.id='paint-target-effect';
 layerPaint.classList.toggle('selected',paintTarget==='layer');
 smartPaint.classList.toggle('selected',paintTarget==='effect');
 smartPaint.disabled=!effect;
 paintMode.append(layerPaint,smartPaint);root.append(paintMode);
 const targetHelp=document.createElement('p');targetHelp.className='property-help';
 targetHelp.textContent=paintTarget==='effect'
   ?'Paint white to reveal or black to remove this procedural mask. Use Restore to erase only your painted corrections; the generator remains editable.'
   :'Paint white to reveal or black to hide the entire material layer. Smart masks remain unchanged.';
 root.append(targetHelp);
 const maskActions=document.createElement('div');maskActions.className='property-actions';
 if(paintTarget==='effect'&&effect){
   maskActions.append(
     button('Clear corrections',()=>{
       gpu.beginPaintStroke(layer,effect.id);gpu.clearEffectPaint(layer,effect.id,null);
       mark(index(),null,effect.id,false);
     }),
     button('Mask black',()=>{
       gpu.beginPaintStroke(layer,effect.id);gpu.clearEffectPaint(layer,effect.id,0);
       mark(index(),null,effect.id,false);
     }),
     button('Mask white',()=>{
       gpu.beginPaintStroke(layer,effect.id);gpu.clearEffectPaint(layer,effect.id,1);
       mark(index(),null,effect.id,false);
     })
   );
 }else{
   maskActions.append(
     button('Clear mask',()=>{gpu.beginPaintStroke(layer);gpu.fillMask(layer,0);mark(index(),null,null,false);}),
     button('Fill mask',()=>{gpu.beginPaintStroke(layer);gpu.fillMask(layer,1);mark(index(),null,null,false);})
   );
 }
 root.append(maskActions);
 const brushRow=document.createElement('div');brushRow.className='row';
 const brushLabel=document.createElement('label');brushLabel.textContent='Brush preset';
 const brushSelect=document.createElement('select');brushSelect.id='brush-preset';
 for(const preset of BRUSH_PRESETS){
   const option=document.createElement('option');option.value=preset.id;option.textContent=preset.name;
   brushSelect.append(option);
 }
 brushSelect.value=brushPreset;
 brushSelect.addEventListener('change',()=>{
   const preset=findBrushPreset(brushSelect.value);
   brushPreset=preset.id;brushShape=preset.shape;brushRadius=preset.radius;
   brushHardness=preset.hardness;brushStrength=preset.strength;
   brushSpacing=preset.spacing;brushGrain=preset.grain;brushJitter=preset.jitter;
   renderProperties();
 });
 brushRow.append(brushLabel,brushSelect);root.append(brushRow);
 for(const [name,key,min,max,step,get,set] of [
   ['Radius','brushRadius',.005,.6,.005,()=>brushRadius,v=>brushRadius=v],
   ['Hardness','brushHardness',.01,.99,.01,()=>brushHardness,v=>brushHardness=v],
   ['Strength','brushStrength',.02,1,.01,()=>brushStrength,v=>brushStrength=v],
   ['Spacing','brushSpacing',.07,.75,.01,()=>brushSpacing,v=>brushSpacing=v],
   ['Grain','brushGrain',0,1,.01,()=>brushGrain,v=>brushGrain=v],
   ['Jitter','brushJitter',0,.75,.01,()=>brushJitter,v=>brushJitter=v]
 ]){
   root.append(numericControl({name,value:get(),min,max,step,
     defaultValue:BRUSH_DEFAULTS[key],onChange:set}));
 }
 const shortcuts=document.createElement('div');shortcuts.className='brush-shortcuts';
 const restore=button('Restore generated',()=>{
   if(!effect){status('Select a smart mask first');return;}
   setTool('restore');
 });restore.id='tool-restore-inline';
 const undo=button('↶ Undo brush',()=>{
   if(gpu.undoPaint()){mark(index(),'paint',null,false);renderLayers();}
 });undo.id='btn-undo-paint';
 const redo=button('↷ Redo',()=>{
   if(gpu.redoPaint()){mark(index(),'paint',null,false);renderLayers();}
 });redo.id='btn-redo-paint';
 shortcuts.append(restore,undo,redo);root.append(shortcuts);
 const brushHelp=document.createElement('p');brushHelp.className='property-help';
 brushHelp.textContent='B / E / R for white, black, restore. Brush strokes work in 3D and UV views; pen pressure is supported. Ctrl+Z / Ctrl+Shift+Z undo or redo strokes.';
 root.append(brushHelp);
}
function normalizeLayerMasksIfMissing(layer){
 if(!Array.isArray(layer.masks))normalizeLayerMasks(layer,true);
}
function addLayer(template={}){
  const layer=newLayer(template);
  const i=layers.findIndex(l=>l.id===selected);
  layers.splice(i+1,0,layer);selected=layer.id;expandedLayers.add(selected);selectedMaskId=layer.masks[0]?.id;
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
  if(clone.imageData)await gpu.setLayerImage(clone);
  selected=clone.id;selectedMaskId=clone.masks[0]?.id;
  expandedLayers.add(clone.id);
  mark(position+1);renderLayers();renderProperties();
};
$('btn-remove-layer').onclick=()=>{
  if(layers.length<=1){status('At least one layer is required');return;}
  const i=layers.findIndex(l=>l.id===selected);
  if(i<0)return;
  layers.splice(i,1);selected=layers[Math.min(i,layers.length-1)].id;selectedMaskId=currentLayer()?.masks?.[0]?.id;
  mark(i);renderLayers();renderProperties();
};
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
$('channel-view').onchange=refreshPreview;
$('tab-3d').onclick=()=>{uvTab=false;toggleView();};
$('tab-uv').onclick=()=>{uvTab=true;toggleView();};
function toggleView(){
  $('tab-3d').classList.toggle('selected',!uvTab);
  $('tab-uv').classList.toggle('selected',uvTab);
  refreshPreview();
}
function setTool(name){
 if(name==='restore'&&paintTarget!=='effect'){
   status('Select an individual smart mask before restoring its generated coverage');
   return;
 }
 tool=name;
 ['orbit','paint','erase','restore'].forEach(id=>$('tool-'+id)?.classList.toggle('active',id===name));
 const active=name!=='orbit';
 gpu.controls.enabled=!active&&!uvTab;
 gpu.renderer.domElement.style.cursor=active?'crosshair':'grab';
}
$('tool-orbit').onclick=()=>setTool('orbit');
$('tool-paint').onclick=()=>setTool('paint');
$('tool-erase').onclick=()=>setTool('erase');
$('tool-restore').onclick=()=>setTool('restore');
$('btn-reset-camera').onclick=()=>gpu.frame();
const canvas=gpu.renderer.domElement;
function queueStrokeDabs(){
 if(paintRAF||!paintQueue.length)return;
 paintRAF=requestAnimationFrame(()=>{
   paintRAF=0;
   const layer=layers.find(l=>l.id===strokeLayerId);
   if(!layer){paintQueue=[];return;}
   const batches=paintQueue.splice(0,paintQueue.length);
   gpu.paintDabs(layer,batches,tool==='erase',brushRadius,brushHardness,brushStrength,{
     maskId:strokeMaskId,restore:tool==='restore',
     shape:brushShape,grain:brushGrain,seed:paintSeed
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
canvas.addEventListener('pointerdown',e=>{
 if(tool==='orbit'||e.button!==0||busy||!gpu.maps.position)return;
 const layer=currentLayer(),maskId=paintTarget==='effect'?selectedMaskId:null;
 if(!layer||maskId&&!layer.masks.some(mask=>mask.id===maskId))return;
 const hit=hitForEvent(e);
 if(!hit)return;
 painting=true;strokeLayerId=layer.id;strokeMaskId=maskId;
 strokeLastHit=null;paintSeed++;
 gpu.beginPaintStroke(layer,maskId);
 canvas.setPointerCapture(e.pointerId);
 stroke(e);
 e.preventDefault();
});
canvas.addEventListener('pointermove',e=>{if(painting)stroke(e);});
function stroke(e){
 if(!painting)return;
 const hit=hitForEvent(e);
 if(!hit)return;
 hit.pressure=strokePressure(e);
 const dabs=spacedDabs(strokeLastHit,hit,brushRadius,brushSpacing,{
   max:48,jitter:brushJitter,seed:paintSeed+paintQueue.length
 });
 if(dabs.length){
   paintQueue.push(...dabs);
   queueStrokeDabs();
   strokeLastHit=hit;
 }
}
function stop(){
 if(!painting)return;
 painting=false;
 if(paintRAF){cancelAnimationFrame(paintRAF);paintRAF=0;}
 if(paintQueue.length){
   const layer=layers.find(l=>l.id===strokeLayerId);
   if(layer){
     gpu.paintDabs(layer,paintQueue.splice(0),tool==='erase',brushRadius,brushHardness,brushStrength,{
       maskId:strokeMaskId,restore:tool==='restore',
       shape:brushShape,grain:brushGrain,seed:paintSeed
     });
     mark(layers.indexOf(layer),null,strokeMaskId,false);
   }
 }
 strokeLastHit=null;strokeLayerId=null;strokeMaskId=null;
 scheduleFinalize(120);
}
canvas.addEventListener('pointerup',stop);
canvas.addEventListener('pointercancel',stop);
canvas.addEventListener('lostpointercapture',stop);

async function useMesh(file){
  if(busy){status('Finish the current operation before importing another mesh.');return;}
  beginOperation('Importing mesh','Reading '+file.name+'…');
  const started=performance.now();
  try{
    await paintOpportunity();
    const result=await importMesh(file,message=>reportOperation(message));
    reportOperation('Installing geometry · '+result.triangleCount.toLocaleString()+' triangles',.75);
    await paintOpportunity();
    gpu.setGeometry(result,{deferPresentation:true});
    $('mesh-info').textContent=result.name+' · '+result.triangleCount.toLocaleString()+' tris · '+result.geometry.getAttribute('position').count.toLocaleString()+' vertices'+(result.meshCount>1?' · '+result.meshCount+' meshes':'');
    $('map-bake-status').textContent='Not baked · Open Mesh Maps to bake when ready';
    // The newly imported mesh has no baked maps yet; show its geometry.
    uvTab=false;$('channel-view').value='material';toggleView();
    reportOperation('Uploading geometry to GPU…',.9);
    await paintOpportunity();
    await gpu.presentGeometry();
    operation.update('Mesh imported',1);
    status('Mesh imported · '+((performance.now()-started)/1000).toFixed(2)+'s · Bake mesh maps when ready.');
  }catch(error){console.error(error);status('Import failed: '+error.message);}
  finally{gpu._deferPresentation=false;endOperation();}
}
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
  if(window.peentDesktop){
    const result=await window.peentDesktop.saveFile(name,bytes);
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
    const maps=await gpu.exportMaps();
    const archive=zipSync(maps,{level:4});
    const base=(gpu.model?.name||'Peent3D').replace(/\.[^.]+$/,'').replace(/[^a-z0-9_-]/gi,'_');
    if(await writeFile(base+'_Maps.zip',archive))status('Exported '+Object.keys(maps).length+' maps to ZIP');
    else status('Export canceled');
  }catch(error){console.error(error);status('Export failed: '+error.message);}
  finally{busy=false;}
};
async function projectData(){
  const model=gpu.model,g=model.geometry;
  const array=name=>g.getAttribute(name)?Array.from(g.getAttribute(name).array):null;
  // Version 2 preserves compact vertices, original indices and IDs; version 1
  // remains readable and is still used for the demo/legacy expanded meshes.
  const mesh={position:array('position'),normal:array('normal'),uv:array('uv')};
  if(model.compact){
    mesh.index=g.index?Array.from(g.index.array):null;
    mesh.parts=model.parts;
  }
  return {
    format:'peent3d',version:model.compact?2:1,name:model.name,resolution:gpu.size,
    samples:gpu.sampleCount,distance:gpu.rayDistance,layers,
    mesh,baked:!!gpu.maps.position,
    paintMasks:await gpu.capturePaintMasks()
  };
}
$('btn-project').onclick=async()=>{
  if(busy)return;
  busy=true;status('Saving editable project…');
  try{
    const data=await projectData();
    const binary=gzipSync(strToU8(JSON.stringify(data)),{level:5});
    const name=(gpu.model?.name||'Untitled').replace(/\.[^.]+$/,'')+'.peent';
    if(await writeFile(name,binary))status('Project saved');
    else status('Save canceled');
  }catch(error){console.error(error);status('Project save error: '+error.message);}
  finally{busy=false;}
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
    selected=layers.at(-1)?.id;expandedLayers.add(selected);selectedMaskId=layers.at(-1)?.masks?.[0]?.id;
    gpu.layers=layers;
    gpu.clearLayerImages();
    for(const layer of layers)if(layer.imageData)await gpu.setLayerImage(layer);
    $('resolution').value=data.resolution;
    $('samples').value=data.samples;
    $('ray-distance').value=data.distance;
    gpu.setResolution(data.resolution);
    gpu.sampleCount=data.samples;
    gpu.rayDistance=data.distance;
    if(data.version===1||data.baked!==false){
      await gpu.bake((message,fraction)=>reportOperation(message,.15+.80*fraction));
      $('map-bake-status').textContent='✓ Mesh maps baked at '+gpu.size+'px · '+gpu.sampleCount+' ray samples';
      reportOperation('Restoring painted masks…',.95);
      await paintOpportunity();
      await gpu.restorePaintMasks(data.paintMasks);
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
window.addEventListener('keydown',e=>{
  if(busy)return;
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;
  if(e.ctrlKey&&e.key.toLowerCase()==='z'){
   e.preventDefault();
   const changed=e.shiftKey?gpu.redoPaint():gpu.undoPaint();
   if(changed){mark(Math.max(0,layers.findIndex(l=>l.id===selected)),'paint',null,false);renderLayers();}
   return;
 }
 if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();$('btn-project').click();}
  if(e.ctrlKey&&e.key.toLowerCase()==='o'){e.preventDefault();$('btn-import').click();}
  if(e.key.toLowerCase()==='b')setTool('paint');
  if(e.key.toLowerCase()==='e')setTool('erase');
 if(e.key.toLowerCase()==='r')setTool('restore');
  if(e.key.toLowerCase()==='v')setTool('orbit');
  if(e.key.toLowerCase()==='f')gpu.frame();
});
renderLayers();renderProperties();refreshPreview();
if(new URLSearchParams(location.search).get('smoke')==='1'){
  $('resolution').value='256';
  $('samples').value='8';
}
gpu.setGeometry(createDemoMesh({deferAnalysis:true}));
$('mesh-info').textContent=gpu.model.name+' · '+gpu.model.triangleCount.toLocaleString()+' tris';
bake();
