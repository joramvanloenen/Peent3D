import {TEXTURE_CHANNELS,TEXTURE_FILE_LIMIT,defaultComponent,layerTextureMaps,inferTextureSlots,textureSetName,validTextureData} from './texture-sets.js';

const accept='.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';
const readFile=file=>new Promise((resolve,reject)=>{
 if(file.size>TEXTURE_FILE_LIMIT){reject(Error(file.name+' exceeds 16 MiB'));return;}
 const reader=new FileReader();reader.onerror=()=>reject(Error('Could not read '+file.name));
 reader.onload=()=>{if(!validTextureData(reader.result))reject(Error('Use PNG, JPEG or WebP images.'));else resolve(reader.result);};
 reader.readAsDataURL(file);
});
export function createTextureSetPanel({onApply}){
 const dialog=document.getElementById('texture-set-dialog');
 const $=id=>document.getElementById('texture-set-'+id);
 let maps={},target=null,working=false;
 const rows=new Map();
 function report(text){$('status').textContent=text;}
 function refresh(){
  for(const [key,row] of rows){
   const entry=maps[key];row.name.textContent=entry?.name||'Not assigned';row.name.title=entry?.name||'Choose an image';
   row.clear.disabled=!entry||working;row.pick.disabled=working;
   if(row.component){row.component.value=entry?.component||defaultComponent(key);row.component.disabled=!entry||working;}
   row.thumb.hidden=!entry;if(entry)row.thumb.src=entry.data;else row.thumb.removeAttribute('src');
  }
  $('apply').disabled=working||(!target&&!Object.keys(maps).length);
  $('bulk').disabled=working;$('close').disabled=working;
  $('normal-options').hidden=!maps.normal;
 }
 async function fileEntry(file,component){
  return {name:file.name,data:await readFile(file),component};
 }
 for(const [key,label] of TEXTURE_CHANNELS){
  const row=document.createElement('div');row.className='texture-set-row';row.dataset.channel=key;
  const title=document.createElement('label');title.textContent=label;
  const pick=document.createElement('button');pick.type='button';pick.className='texture-set-pick';pick.id='texture-set-pick-'+key;pick.setAttribute('aria-label','Choose '+label+' image');
  const thumb=document.createElement('img');thumb.alt='';thumb.hidden=true;
  const name=document.createElement('span');name.className='texture-set-file-name';pick.append(thumb,name);
  const input=document.createElement('input');input.type='file';input.accept=accept;input.hidden=true;input.id='texture-set-file-'+key;
  pick.onclick=()=>input.click();
  input.onchange=async()=>{const file=input.files?.[0];input.value='';if(!file||working)return;
   working=true;refresh();try{maps[key]=await fileEntry(file,defaultComponent(key));report('Assigned '+file.name);}catch(e){report(e.message);}finally{working=false;refresh();}
  };
  const clear=document.createElement('button');clear.type='button';clear.textContent='✕';clear.id='texture-set-clear-'+key;clear.setAttribute('aria-label','Clear '+label);clear.onclick=()=>{delete maps[key];refresh();};
  let component=null;
  if(!['baseColor','normal'].includes(key)){
   component=document.createElement('select');component.setAttribute('aria-label',label+' source channel');component.id='texture-set-component-'+key;
   for(const [id,text] of [['r','R'],['g','G'],['b','B'],['a','A'],['luma','Gray'],...(key==='roughness'?[['gloss','1 − R']]:[])])component.append(new Option(text,id));
   component.onchange=()=>{if(maps[key])maps[key]={...maps[key],component:component.value};};
  }
  row.append(title,pick,component||document.createElement('span'),clear,input);$('rows').append(row);
  rows.set(key,{pick,name,clear,thumb,component});
 }
 $('bulk').onclick=()=>$('files').click();
 $('files').onchange=async()=>{
  const files=Array.from($('files').files||[]);$('files').value='';if(!files.length||working)return;
  working=true;refresh();
  const unknown=[],assigned=[],failed=[];let first=null;
  try{
   for(const file of files){
    const slots=inferTextureSlots(file.name);if(!slots.length){unknown.push(file.name);continue;}
    try{
     const entry=await fileEntry(file,slots[0][1]);
     for(const [key,component] of slots){maps[key]={...entry,component};assigned.push(key);}
     if(slots.some(([key])=>key==='normal')&&/(?:normal[-_ ]?dx|directx)/i.test(file.name))$('normal-y').checked=true;
     first||=file.name;
    }catch(e){failed.push(e.message);}
   }
   if(!target&&first&&$('name').value==='Imported textures')$('name').value=textureSetName(first);
   report([assigned.length?assigned.length+' map slots assigned.':'No map names recognized.',unknown.length?'Assign manually: '+unknown.join(', '):'',...failed].filter(Boolean).join(' '));
  }finally{working=false;refresh();}
 };
 $('close').onclick=()=>dialog.close();
 dialog.addEventListener('cancel',e=>{if(working)e.preventDefault();});
 $('apply').onclick=async()=>{
  if(working)return;
  working=true;refresh();report('Loading textures…');
  try{
   await onApply(target,{name:$('name').value.trim()||'Imported textures',textureMaps:maps,imageData:null,projection:$('projection').value,
    scale:Math.max(.1,Math.min(20,Number($('scale').value)||1)),texturesOnly:$('only').checked,
    normalYFlip:$('normal-y').checked,normalStrength:Math.max(0,Math.min(2,Number($('normal-strength').value)||0))});
   dialog.close();
  }catch(error){report('Import failed: '+error.message);}
  finally{working=false;refresh();}
 };
 return {
  get isOpen(){return dialog.open;},
  open(layer=null){
   target=layer;maps=layer?layerTextureMaps(layer):{};
   $('title').textContent=layer?'Edit layer textures':'Import texture set';
   $('name').value=layer?.name||'Imported textures';$('projection').value=layer?.projection||'uv';
   $('scale').value=layer&&Object.keys(maps).length?layer.scale:1;
   $('only').checked=layer?layer.texturesOnly===true:true;
   $('normal-y').checked=layer?.normalYFlip===true;$('normal-strength').value=layer?.normalStrength??1;
   $('apply').textContent=layer?'Apply to layer':'Create texture layer';
   report('');refresh();dialog.showModal();
  }
 };
}
