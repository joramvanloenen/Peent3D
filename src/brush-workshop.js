import {createScrub,icon} from './ui-components.js';
import {screenBrushHit,spacedDabs} from './brush-presets.js';
import {BRUSH_LIBRARY_KEY,BRUSH_DEFAULTS,BUILTIN_BRUSHES,TIP_SHAPES,TEXTURES,TIP_SIZE,
 normalizeBrush,parseBrushLibrary,encodeBrushLibrary,newBrushPreset,brushTipKey,generateBrushTip,previewDabs,expandBrushDabs} from './brush-authoring.js';

const el=(tag,cls='',txt='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt)n.textContent=txt;return n;};
const button=(txt,id,fn,cls='')=>{const b=el('button',cls,txt);b.type='button';b.id=id;b.onclick=fn;return b;};
function alphaCanvas(brush){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=TIP_SIZE;
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(TIP_SIZE,TIP_SIZE),data=generateBrushTip(brush);
 for(let y=0;y<TIP_SIZE;y++)for(let x=0;x<TIP_SIZE;x++){
   const k=((TIP_SIZE-1-y)*TIP_SIZE+x)*4;image.data[k]=image.data[k+1]=image.data[k+2]=240;image.data[k+3]=data[y*TIP_SIZE+x];
 }
 ctx.putImageData(image,0,0);return canvas;
}
function renderStamps(ctx,height,source,radius,brush,dabs){
 for(const d of dabs){
   ctx.save();ctx.translate(d.point.x,height-d.point.y);ctx.rotate(-d.tip[2]);
   ctx.scale(d.tip[0],d.tip[1]*Math.abs(d.tip[0]));
   ctx.globalAlpha=Math.max(0,Math.min(1,brush.strength*d.pressure*d.tip[3]));
   ctx.drawImage(source,-radius,-radius,2*radius,2*radius);ctx.restore();
 }
}
function renderStroke(canvas,brush,tip=null,thumbnail=false){
 const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d'),b=normalizeBrush(brush);
 const {radius,dabs}=previewDabs(b,w,h,{thumbnail});
 ctx.clearRect(0,0,w,h);ctx.fillStyle='#171b20';ctx.fillRect(0,0,w,h);
 const source=tip||alphaCanvas(b);
 renderStamps(ctx,h,source,radius,b,dabs);
}
async function loadImageTip(file){
 if(!file?.type.startsWith('image/')||file.size>16*1024*1024)throw Error('Choose a PNG, JPEG or WebP under 16 MiB.');
 const bitmap=await createImageBitmap(file);
 try{
  const c=document.createElement('canvas');c.width=c.height=TIP_SIZE;const ctx=c.getContext('2d',{willReadFrequently:true});
  const fit=TIP_SIZE/Math.max(bitmap.width,bitmap.height),w=bitmap.width*fit,h=bitmap.height*fit,x=(TIP_SIZE-w)/2,y=(TIP_SIZE-h)/2;
  ctx.drawImage(bitmap,x,y,w,h);
  const rgba=ctx.getImageData(0,0,TIP_SIZE,TIP_SIZE).data,alpha=new Uint8Array(TIP_SIZE*TIP_SIZE);
  let transparency=false;
  for(let yy=Math.ceil(y+1);yy<y+h-1;yy++)for(let xx=Math.ceil(x+1);xx<x+w-1;xx++)if(rgba[(yy*TIP_SIZE+xx)*4+3]<250)transparency=true;
  for(let yy=0;yy<TIP_SIZE;yy++)for(let xx=0;xx<TIP_SIZE;xx++){
    const i=(yy*TIP_SIZE+xx)*4,a=rgba[i+3]/255;
    alpha[(TIP_SIZE-1-yy)*TIP_SIZE+xx]=transparency?rgba[i+3]:Math.round((rgba[i]*.2126+rgba[i+1]*.7152+rgba[i+2]*.0722)*a);
  }
  return btoa(String.fromCharCode(...alpha));
 }finally{bitmap.close();}
}
export function createBrushWorkshop({getCurrent,onApply,onLibraryChange,onStatus,saveFile}){
 let custom=[],draft=normalizeBrush(),tab='tip',filter='all',query='',previewFrame=0,tipCache=null,tipKey='';
 try{custom=parseBrushLibrary(localStorage.getItem(BRUSH_LIBRARY_KEY));}catch{}
 const all=()=>[...BUILTIN_BRUSHES,...custom],find=id=>all().find(b=>b.id===id);
 const dialog=el('dialog','brush-workshop');dialog.id='brush-workshop';dialog.setAttribute('aria-labelledby','brush-workshop-title');
 const header=el('header','brush-workshop-header'),title=el('h2','','Brush workshop');title.id='brush-workshop-title';
 const close=button('×','brush-workshop-close',()=>dialog.close());close.setAttribute('aria-label','Close brush workshop');header.append(title,close);
 const body=el('div','brush-workshop-body'),gallery=el('aside','brush-workshop-gallery'),editor=el('section','brush-workshop-editor');
 const galleryHeader=el('div','brush-gallery-header');galleryHeader.append(el('h3','','Brush gallery'));
 const search=el('input');search.type='search';search.placeholder='Search brushes';search.id='brush-gallery-search';search.setAttribute('aria-label','Search brushes');
 const filters=el('div','brush-gallery-filters'),allButton=button('All','brush-filter-all',()=>{filter='all';renderGallery();}),customButton=button('My brushes','brush-filter-custom',()=>{filter='custom';renderGallery();});
 filters.append(allButton,customButton);
 const grid=el('div','brush-gallery-grid');grid.id='brush-gallery-grid';
 const libraryActions=el('div','brush-library-actions');
 const file=el('input');file.type='file';file.accept='.json,application/json';file.hidden=true;file.id='brush-library-import-file';
 const importButton=button('Import','brush-library-import',()=>file.click());
 const exportButton=button('Export','brush-library-export',async()=>{try{if(await saveFile('Peent3D_Brushes.json',new TextEncoder().encode(encodeBrushLibrary(custom))))message('Brush gallery exported.');}catch(error){message(error.message,true);}});
 libraryActions.append(importButton,exportButton,file);gallery.append(galleryHeader,search,filters,grid,libraryActions);
 const nameRow=el('div','brush-name-row'),name=el('input');name.id='brush-name';name.type='text';name.maxLength=80;name.placeholder='Brush name';name.setAttribute('aria-label','Brush name');
 const saveAs=button('Save new','brush-save-new',()=>save(false),'primary');
 const update=button('Update','brush-save-update',()=>save(true));
 const remove=button('Delete','brush-delete',()=>{if(!custom.some(b=>b.id===draft.id))return;try{persist(custom.filter(b=>b.id!==draft.id));draft={...draft,id:'unsaved'};renderGallery();syncName();message('Preset removed; the current brush is still editable.');}catch(error){message(error.message,true);}});
 nameRow.append(name,saveAs,update,remove);
 const preview=el('canvas','brush-stroke-preview');preview.id='brush-preview';preview.width=540;preview.height=140;preview.setAttribute('aria-label','Live preview of brush stroke');
 const previewRow=el('div','brush-preview-row'),tip=el('canvas','brush-tip-preview');tip.width=tip.height=104;tip.id='brush-tip-preview';tip.setAttribute('aria-label','Current brush tip');
 previewRow.append(tip,preview);
 const tabs=el('div','brush-editor-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Brush settings');
 const sections=[['tip','Tip'],['dynamics','Dynamics'],['scatter','Scatter'],['texture','Texture'],['dual','Dual tip'],['transfer','Transfer']];
 for(const [id,label] of sections){const b=button(label,'brush-tab-'+id,()=>{tab=id;renderFields();});b.setAttribute('role','tab');tabs.append(b);}
 const fields=el('div','brush-editor-fields');fields.id='brush-editor-fields';fields.setAttribute('role','tabpanel');
 const testPad=el('div','brush-test-pad'),testHeader=el('div','brush-test-header');
 testHeader.append(el('span','','Test stroke'),button('Clear','brush-test-clear',()=>clearScratch()));
 const scratch=el('canvas','brush-test-canvas');scratch.id='brush-test-canvas';scratch.width=600;scratch.height=140;
 scratch.setAttribute('aria-label','Paint a test stroke with the current brush');scratch.title='Drag here to test the current brush';
 testPad.append(testHeader,scratch);editor.append(nameRow,previewRow,tabs,fields,testPad);body.append(gallery,editor);
 let scratchStroke=null;
 function clearScratch(){
   const rect=scratch.getBoundingClientRect();if(rect.width&&rect.height){scratch.width=Math.round(rect.width);scratch.height=Math.round(rect.height);}
   const ctx=scratch.getContext('2d');ctx.fillStyle='#171b20';ctx.fillRect(0,0,scratch.width,scratch.height);scratchStroke=null;
 }
 function scratchPoint(event,final=false){
   const state=scratchStroke;if(!state)return;
   const rect=scratch.getBoundingClientRect(),hit=screenBrushHit(event,rect);if(!hit)return;
   hit.point.x*=scratch.width/rect.width;hit.point.y*=scratch.height/rect.height;
   state.raw=event;
   if(!final&&state.previous&&state.brush.smoothing>0)hit.point.lerpVectors(state.previous.point,hit.point,1-state.brush.smoothing);
   const dabs=spacedDabs(state.previous,hit,state.radius,state.brush.spacing,{max:96});
   if(dabs.length){
     const stamps=expandBrushDabs(dabs,state.brush,state.radius,{seed:state.seed,index:state.index,previous:state.previous,screen:true});
     renderStamps(scratch.getContext('2d'),scratch.height,state.tip,state.radius,state.brush,stamps);
     state.previous=hit;state.index+=dabs.length;
   }
 }
 scratch.onpointerdown=e=>{
   if(e.button!==0)return;e.preventDefault();
   const rect=scratch.getBoundingClientRect();if(Math.abs(scratch.width-rect.width)>1||Math.abs(scratch.height-rect.height)>1)clearScratch();
   const brush=normalizeBrush(draft);scratchStroke={brush,radius:brush.screenSize*.5,tip:alphaCanvas(brush),previous:null,index:0,seed:Date.now()%100000};
   scratch.setPointerCapture(e.pointerId);scratchPoint(e);
 };
 scratch.onpointermove=e=>scratchPoint(e);
 scratch.onpointerup=()=>{if(scratchStroke?.raw&&scratchStroke.brush.smoothing>0)scratchPoint(scratchStroke.raw,true);scratchStroke=null;};
 scratch.onpointercancel=scratch.onlostpointercapture=()=>{scratchStroke=null;};

 const footer=el('footer','brush-workshop-footer'),note=el('span','brush-workshop-status');note.id='brush-workshop-status';note.setAttribute('role','status');
 const use=button('Use brush','brush-use',()=>{draft=normalizeBrush({...draft,name:name.value.trim()||draft.name});onApply(draft);dialog.close();},'primary');
 footer.append(note,use);dialog.append(header,body,footer);document.body.append(dialog);
 function message(text,error=false){note.textContent=text;note.classList.toggle('error',error);if(error)onStatus?.('Brush gallery · '+text);}
 function persist(next){const raw=encodeBrushLibrary(next);localStorage.setItem(BRUSH_LIBRARY_KEY,raw);custom=next;onLibraryChange?.();}
 function save(replace){
   try{
    const label=name.value.trim();if(!label)throw Error('Enter a brush name.');
    if(replace&&!custom.some(b=>b.id===draft.id))throw Error('Built-in presets are read-only; save a new one instead.');
    const recipe=replace?normalizeBrush({...draft,name:label}):newBrushPreset(draft,label);
    persist(replace?custom.map(b=>b.id===recipe.id?recipe:b):[...custom,recipe]);
    draft=recipe;filter='custom';search.value='';query='';renderGallery();syncName();message('Saved '+recipe.name+'.');
   }catch(error){message(error.message,true);}
 }
 file.onchange=async()=>{
  try{
    const f=file.files?.[0];file.value='';if(!f)return;if(f.size>4*1024*1024)throw Error('Brush library exceeds 4 MiB.');
    const parsed=JSON.parse(await f.text());
    if(parsed?.format!=='peent3d-brush-library'||parsed.version!==1||!Array.isArray(parsed.brushes))throw Error('Not a Peent3D brush library.');
    const incoming=parseBrushLibrary(parsed);if(!incoming.length)throw Error('No valid brush presets in this file.');
    const known=new Set(custom.map(b=>b.id)),next=[...custom,...incoming.filter(b=>!known.has(b.id))];
    persist(next);filter='custom';query='';search.value='';renderGallery();message('Imported '+(next.length-(known.size))+' new presets.');
  }catch(error){message(error.message,true);}
 };
 const thumbCache=new Map();
 function renderGallery(){
   grid.replaceChildren();
   allButton.setAttribute('aria-pressed',String(filter==='all'));customButton.setAttribute('aria-pressed',String(filter==='custom'));
   const list=(filter==='custom'?custom:all()).filter(b=>b.name.toLowerCase().includes(query));
   if(!list.length){grid.append(el('p','brush-empty',filter==='custom'?'Save a brush to start your collection.':'No brushes match your search.'));return;}
   for(const b of list){
     const card=el('button','brush-gallery-card');card.type='button';card.dataset.brushId=b.id;card.setAttribute('aria-pressed',String(draft.id===b.id));card.title=b.name;
     const c=el('canvas');c.width=128;c.height=56;const key=b.id+brushTipKey(b)+JSON.stringify([b.screenSize,b.angle,b.roundness,b.scatter,b.count,b.spacing,b.sizeJitter,b.angleJitter,b.roundnessJitter,b.strength,b.flowJitter,b.flowPressure,b.sizePressure,b.angleDirection]);
     if(thumbCache.has(key))c.getContext('2d').putImageData(thumbCache.get(key),0,0);
     else{renderStroke(c,b,null,true);if(thumbCache.size>100)thumbCache.clear();thumbCache.set(key,c.getContext('2d').getImageData(0,0,c.width,c.height));}
     card.append(c,el('span','',b.name));card.onclick=()=>{draft=normalizeBrush(b);syncName();renderFields();renderGallery();message('');};
     card.ondblclick=()=>{onApply(draft);dialog.close();};grid.append(card);
   }
 }
 search.oninput=()=>{query=search.value.toLowerCase().trim();renderGallery();};
 function syncName(){name.value=draft.name;const editable=custom.some(b=>b.id===draft.id);update.disabled=remove.disabled=!editable;}
 function setValue(k,v){draft[k]=v;queuePreview();}
 function slider(label,k,min,max,step,mult=1){
   fields.append(createScrub({name:label,id:'brush-edit-'+k,min,max,step,value:Math.round(draft[k]*mult*10000)/10000,
     defaultValue:BRUSH_DEFAULTS[k]*mult,onChange:v=>setValue(k,v/mult)}));
 }
 function toggle(label,k,refresh=false){
   const row=el('label','brush-check'),check=el('input');check.type='checkbox';check.id='brush-edit-'+k;check.checked=draft[k];
   check.onchange=()=>{setValue(k,check.checked);if(refresh)renderFields();};row.append(check,el('span','',label));fields.append(row);
 }
 function select(label,k,values,refresh=false){
   const row=el('label','brush-select-row'),labelEl=el('span','',label),s=el('select');s.id='brush-edit-'+k;s.setAttribute('aria-label',label);
   for(const [i,v] of values.entries()){const o=el('option','',typeof v==='string'?v:v[1]);o.value=typeof v==='string'?String(i):String(v[0]);if(k==='shape'&&i===6&&!draft.tipImage)o.disabled=true;s.append(o);}
   s.value=String(draft[k]);s.onchange=()=>{setValue(k,typeof draft[k]==='number'?Number(s.value):s.value);if(refresh)renderFields();};
   row.append(labelEl,s);fields.append(row);
 }
 function renderFields(){
   fields.replaceChildren();for(const [id] of sections){const b=dialog.querySelector('#brush-tab-'+id);b.setAttribute('aria-selected',String(tab===id));b.classList.toggle('selected',tab===id);}
   if(tab==='tip'){
     select('Tip shape','shape',TIP_SHAPES,true);
     const imgFile=el('input');imgFile.type='file';imgFile.accept='image/png,image/jpeg,image/webp';imgFile.hidden=true;imgFile.id='brush-tip-file';
     const upload=button('Import tip image…','brush-import-tip',()=>imgFile.click());upload.prepend(icon('image'));
     imgFile.onchange=async()=>{try{const f=imgFile.files?.[0];if(!f)return;draft.tipImage=await loadImageTip(f);draft.shape=6;draft.tipInvert=false;renderFields();message('Image tip ready. Save a preset to keep it.');}catch(error){message(error.message,true);}};
     fields.append(upload,imgFile);
     if(draft.shape===6)toggle('Invert image coverage','tipInvert');
     slider('Screen size (px)','screenSize',4,600,1);
     slider('Surface radius','radius',.005,.6,.005);
     slider('Hardness %','hardness',1,99,1,100);
     slider('Spacing %','spacing',7,150,1,100);
     slider('Roundness %','roundness',5,100,1,100);slider('Angle °','angle',-180,180,1);
   }else if(tab==='dynamics'){
     slider('Size jitter %','sizeJitter',0,100,1,100);slider('Minimum size %','minSize',5,100,1,100);toggle('Size from pen pressure','sizePressure');
     slider('Angle jitter %','angleJitter',0,100,1,100);toggle('Angle follows stroke direction','angleDirection');
     slider('Roundness jitter %','roundnessJitter',0,100,1,100);slider('Minimum roundness %','minRoundness',5,100,1,100);toggle('Roundness from pressure','roundnessPressure');
     toggle('Flip X jitter','flipX');toggle('Flip Y jitter','flipY');
   }else if(tab==='scatter'){
     slider('Scatter %','scatter',0,1000,1,100);toggle('Both axes','bothAxes');slider('Count','count',1,8,1);slider('Count jitter %','countJitter',0,100,1,100);
   }else if(tab==='texture'){
     slider('Texture amount %','grain',0,100,1,100);select('Pattern','textureType',TEXTURES);slider('Texture scale','textureScale',.5,20,.1);
   }else if(tab==='dual'){
     toggle('Enable secondary tip','dual',true);
     if(draft.dual){select('Secondary shape','dualShape',TIP_SHAPES.slice(0,6));select('Combine','dualMode',[['multiply','Multiply'],['max','Maximum'],['subtract','Subtract']]);
      slider('Secondary size %','dualSize',10,200,1,100);slider('Spacing %','dualSpacing',0,100,1,100);slider('Scatter %','dualScatter',0,100,1,100);slider('Count','dualCount',1,8,1);}
   }else{
     slider('Flow %','strength',2,100,1,100);slider('Flow jitter %','flowJitter',0,100,1,100);toggle('Flow from pen pressure','flowPressure');slider('Stroke smoothing %','smoothing',0,90,1,100);
   }
   queuePreview();
 }
 function queuePreview(){
   if(previewFrame)return;
   previewFrame=requestAnimationFrame(()=>{
    previewFrame=0;const b=normalizeBrush(draft),key=brushTipKey(b);
    if(key!==tipKey||!tipCache){tipCache=alphaCanvas(b);tipKey=key;}
    const ctx=tip.getContext('2d');ctx.fillStyle='#171b20';ctx.fillRect(0,0,tip.width,tip.height);
    ctx.save();ctx.translate(tip.width/2,tip.height/2);ctx.rotate(-b.angle*Math.PI/180);ctx.scale(1,b.roundness);ctx.drawImage(tipCache,-42,-42,84,84);ctx.restore();
    renderStroke(preview,b,tipCache);
   });
 }
 function open(){draft=normalizeBrush(getCurrent());tab='tip';query='';search.value='';filter='all';syncName();message('');renderGallery();renderFields();dialog.showModal();clearScratch();name.focus();}
 dialog.addEventListener('close',()=>{if(previewFrame)cancelAnimationFrame(previewFrame);previewFrame=0;});
 return {open,find,presets:all,get isOpen(){return dialog.open;}};
}
