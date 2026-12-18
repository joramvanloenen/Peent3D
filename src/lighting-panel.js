import {DOME_PRESETS,LIGHT_DEFAULTS,MAX_DOME_BYTES,normalizeLighting,makePresetDome} from './environment-data.js';
import {listDomes,saveDome,deleteDome} from './environment-library.js';
import DomeWorker from './hdri-worker.js?worker&inline';

const SETTINGS_KEY='peent3d.lighting.v1';
export function createLightingPanel(gpu){
 const $=id=>document.getElementById(id);
 const dialog=$('lighting-dialog'),source=$('lighting-source'),fileInput=$('lighting-file'),message=$('lighting-message'),progress=$('lighting-progress');
 const remove=$('lighting-remove'),fields=['intensity','rotation','exposure','blur'];
 let settings={...LIGHT_DEFAULTS},domes=[],pending=null,persisted=true,libraryPromise,selectionEpoch=0;
 try{settings=normalizeLighting(JSON.parse(localStorage.getItem(SETTINGS_KEY)||'{}')||{});}catch{}
 const persist=()=>{try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{}};
 const showMessage=(text,loading=false)=>{message.textContent=text;progress.hidden=!loading;};
 function refresh(){
  source.replaceChildren(...DOME_PRESETS.map(([id,name])=>new Option(name,id)));
  if(domes.length){
   const group=document.createElement('optgroup');group.label='My HDRI domes';
   for(const dome of domes)group.append(new Option(dome.name,dome.id));
   source.append(group);
  }
  source.value=settings.source;
  remove.disabled=Boolean(pending)||!domes.some(d=>d.id===settings.source);
  source.disabled=Boolean(pending);
  $('lighting-import').disabled=Boolean(pending);
  for(const key of fields){const field=$('lighting-'+key);field.value=settings[key];$('lighting-'+key+'-value').textContent=key==='rotation'?settings[key]+'°':settings[key].toFixed(2);field.disabled=settings.source==='classic'&&(key==='rotation'||key==='blur'||key==='intensity')||key==='blur'&&!settings.visible;}
  $('lighting-visible').checked=settings.visible;$('lighting-visible').disabled=settings.source==='classic';
 }
 function apply(id,data){
  gpu.setEnvironment(data);
  settings.source=id;gpu.setLightingSettings(settings);persist();refresh();
 }
 function loadLibrary(){
  if(!libraryPromise)libraryPromise=listDomes().then(items=>{domes=items;}).catch(()=>{persisted=false;});
  return libraryPromise;
 }
 function cancel(){
  if(pending){pending.worker.terminate();pending.reject(new DOMException('Cancelled','AbortError'));pending=null;refresh();}
 }
 function decode(file){
  if(file.size>MAX_DOME_BYTES)return Promise.reject(Error('Choose an HDRI file under 256 MB.'));
  cancel();
  return new Promise((resolve,reject)=>{
   const worker=new DomeWorker();pending={worker,reject};refresh();
   const finish=(error,result)=>{worker.terminate();if(pending?.worker===worker)pending=null;refresh();error?reject(error):resolve(result);};
   worker.onmessage=({data})=>finish(data.error?Error(data.error):null,data.result);
   worker.onerror=e=>finish(Error(e.message||'HDRI decoder failed.'));
   worker.postMessage({file});
  });
 }
 async function select(id,imported=null){
  const epoch=++selectionEpoch;
  try{
   if(DOME_PRESETS.some(([key])=>key===id)){
    apply(id,id==='classic'?null:makePresetDome(id));
    showMessage(id==='classic'?'Direct studio lamps.':'Ready · HDR environment lighting');
    return true;
   }
   const dome=imported||domes.find(d=>d.id===id);
   if(!dome)throw Error('Dome is no longer available.');
   showMessage('Decoding '+dome.name+'…',true);
   const data=await decode(dome.file);
   // Let the browser paint the progress indicator before GPU conversion.
   showMessage('Filtering HDR lighting…',true);
   await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
   // A closed picker cancels user-requested loads. Startup restore is allowed.
   if(epoch!==selectionEpoch||(imported&&!dialog.open))return false;
   apply(id,data);
   showMessage(data.originalWidth>data.width?'Ready · '+data.originalWidth+'px source, '+data.width+'px lighting':'Ready · '+data.width+' × '+data.height+' HDRI');
   return true;
  }catch(e){if(e.name!=='AbortError')showMessage('HDRI failed · '+e.message);refresh();return false;}
 }
 source.onchange=()=>{void select(source.value);};
 $('lighting-import').onclick=()=>fileInput.click();
 fileInput.onchange=async()=>{
  const file=fileInput.files?.[0];fileInput.value='';if(!file)return;
  const dome={id:'custom-'+crypto.randomUUID(),name:file.name,file};
  if(!await select(dome.id,dome))return;
  domes.push(dome);refresh();
  try{await saveDome(dome);}catch{showMessage('Ready · This dome could not be saved; available for this session.');}
 };
 remove.onclick=async()=>{
  const id=settings.source;
  if(!domes.some(d=>d.id===id))return;
  await select('studio');domes=domes.filter(d=>d.id!==id);refresh();
  try{await deleteDome(id);}catch{if(persisted)showMessage('Dome removed for this session; disk storage could not be updated.');}
 };
 for(const key of fields)$('lighting-'+key).oninput=e=>{settings[key]=Number(e.target.value);gpu.setLightingSettings(settings);persist();refresh();};
 $('lighting-visible').onchange=e=>{settings.visible=e.target.checked;gpu.setLightingSettings(settings);persist();refresh();};
 $('lighting-reset').onclick=()=>{settings={...LIGHT_DEFAULTS,source:settings.source};gpu.setLightingSettings(settings);persist();refresh();};
 $('lighting-close').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{selectionEpoch++;cancel();showMessage('Ready');});
 refresh();
 return {
  get isOpen(){return dialog.open;},
  async initialize(){
   const desired=settings.source;
   await loadLibrary();
   if(!await select(desired))await select('studio')||await select('classic');
  },
  open(){refresh();dialog.showModal();},
 };
}
