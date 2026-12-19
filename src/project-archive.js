import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate';

// Version 3 is a binary archive. Float maps and mesh streams never pass
// through PNG quantization, decimal JSON arrays or base64. Image inputs
// are stored once even when one ORM file feeds three material channels.
export const PROJECT_VERSION=3;
const MAX_ARCHIVE=1024**3;
const MAX_RAW=2*1024**3;
const TYPES={Uint8Array,Uint16Array,Uint32Array,Int8Array,Int16Array,Int32Array,Float32Array,Float64Array,Uint8ClampedArray};
const byteView=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
const from64=value=>{
 if(Uint8Array.fromBase64)return Uint8Array.fromBase64(value);
 const s=atob(value),out=new Uint8Array(s.length);
 for(let i=0;i<s.length;i++)out[i]=s.charCodeAt(i);return out;
};
const to64=bytes=>{
 if(bytes.toBase64)return bytes.toBase64();
 const chunks=[];for(let i=0;i<bytes.length;i+=8192)chunks.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
 return btoa(chunks.join(''));
};
export function encodeProjectArchive(project){
 const files=Object.create(null),images=new Map(),buffers=new Map();
 let id=0,total=0;
 function add(bytes,compress=true){
  total+=bytes.byteLength;if(total>MAX_RAW)throw Error('Project exceeds the 2 GiB uncompressed snapshot limit.');
  const key='data/'+id+++'.bin';files[key]=[bytes,{level:compress?3:0}];return key;
 }
 function pack(value){
  if(ArrayBuffer.isView(value)){
   const type=value.constructor.name;if(!TYPES[type])throw Error('Unsupported project array '+type);
   let ref=buffers.get(value);if(!ref){ref={$binary:add(byteView(value)),type,length:value.length};buffers.set(value,ref);}
   return ref;
  }
  if(typeof value==='string'&&value.startsWith('data:image/')){
   const match=/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(value);
   if(match){
    let ref=images.get(value);if(!ref){ref={$image:add(from64(match[2]),false),mime:match[1]};images.set(value,ref);}return ref;
   }
  }
  if(Array.isArray(value))return value.map(pack);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,pack(v)]));
  return value;
 }
 const manifest=strToU8(JSON.stringify(pack({...project,format:'peent3d',version:PROJECT_VERSION})));
 if(manifest.byteLength>32*1024**2)throw Error('Project manifest is too large.');
 files['project.json']=[manifest,{level:3}];
 const archive=zipSync(files);
 if(archive.byteLength>MAX_ARCHIVE)throw Error('Compressed project exceeds 1 GiB.');
 return archive;
}
export function isProjectArchive(bytes){return bytes.length>=4&&bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;}
export function decodeProjectArchive(bytes){
 if(bytes.byteLength>MAX_ARCHIVE)throw Error('Project exceeds 1 GiB.');
 let raw=0;const seen=new Set();
 const files=unzipSync(bytes,{filter:entry=>{
  if(!/^(?:project\.json|data\/\d+\.bin)$/.test(entry.name)||seen.has(entry.name))throw Error('Invalid project archive entry.');
  seen.add(entry.name);raw+=entry.originalSize;
  if(seen.size>5000||raw>MAX_RAW||(entry.name==='project.json'&&entry.originalSize>32*1024**2))throw Error('Project archive exceeds safety limits.');
  return true;
 }});
 if(!files['project.json'])throw Error('Project archive has no manifest.');
 const manifest=JSON.parse(strFromU8(files['project.json']));
 if(manifest.format!=='peent3d'||manifest.version!==PROJECT_VERSION)throw Error('Unsupported Peent3D project version.');
 const refs=new Map();
 function get(key){
  if(typeof key!=='string'||!/^data\/\d+\.bin$/.test(key)||!(files[key] instanceof Uint8Array))throw Error('Project buffer is missing.');
  return files[key];
 }
 function unpack(value){
  if(Array.isArray(value))return value.map(unpack);
  if(value&&typeof value==='object'){
   if('$binary' in value){
    const type=Object.hasOwn(TYPES,value.type)?TYPES[value.type]:null,data=get(value.$binary);
    if(!type||!Number.isSafeInteger(value.length)||value.length<0||data.byteLength!==value.length*type.BYTES_PER_ELEMENT)throw Error('Invalid project buffer length.');
    const key=value.$binary+':'+value.type;if(refs.has(key))return refs.get(key);
    const result=new type(data.byteOffset%type.BYTES_PER_ELEMENT===0?data.buffer:data.slice().buffer,data.byteOffset%type.BYTES_PER_ELEMENT===0?data.byteOffset:0,value.length);
    refs.set(key,result);return result;
   }
   if('$image' in value){
    if(!['image/png','image/jpeg','image/webp'].includes(value.mime))throw Error('Invalid project image type.');
    const key=value.$image+':'+value.mime;if(refs.has(key))return refs.get(key);
    const data=get(value.$image);if(data.length>16*1024**2)throw Error('Project image exceeds size limit.');
    const result='data:'+value.mime+';base64,'+to64(data);refs.set(key,result);return result;
   }
   return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,unpack(v)]));
  }
  return value;
 }
 return unpack(manifest);
}
const dims=record=>Number.isInteger(record?.width)&&Number.isInteger(record?.height)&&record.width>0&&record.height>0;
const MAP_REQUIRED=['position','worldNormal','curvature','id','elevation','normal','opacity','signedMeanCurvature','triangleIndex','geometricNormal','edges','edgeAngles','cavity','ao','bentNormal','thickness'];
const MAP_OPTIONAL=['tangent'];
export function validatePackedGeometry(g,triangleCount,expanded=false){
 const a=g?.attributes,p=a?.position;
 if(!p||!(p.array instanceof Float32Array)||p.itemSize!==3||p.array.length%3||!p.array.length)throw Error('Invalid saved mesh positions.');
 const count=p.array.length/3;
 if(count>3*16777216)throw Error('Saved mesh exceeds vertex limit.');
 for(const [name,attr] of Object.entries(a)){
  if(!ArrayBuffer.isView(attr.array)||!Number.isInteger(attr.itemSize)||attr.itemSize<1||attr.itemSize>4||attr.array.length!==count*attr.itemSize)throw Error('Invalid saved mesh attribute '+name);
 }
 if(a.uv&&a.uv.itemSize!==2||a.normal&&a.normal.itemSize!==3)throw Error('Invalid saved UV or normal layout.');
 const index=g.index?.array;
 if(index){
  if(expanded||!(index instanceof Uint16Array||index instanceof Uint32Array)||index.length!==triangleCount*3)throw Error('Invalid saved mesh indices.');
  for(let i=0;i<index.length;i++)if(index[i]>=count)throw Error('Saved mesh index is out of range.');
 }else if(count!==triangleCount*3)throw Error('Saved mesh triangle count differs.');
 if(!Array.isArray(g.box)||g.box.length!==2||g.box.some(v=>!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite))||
    !Array.isArray(g.sphere)||!Array.isArray(g.sphere[0])||g.sphere[0].length!==3||!g.sphere[0].every(Number.isFinite)||!Number.isFinite(g.sphere[1])||g.sphere[1]<=0)throw Error('Invalid saved mesh bounds.');
 if(expanded&&(!a.uv||!a.normal||!a.aUvCentroid||!a.aTriangleId||!a.aMeshId))throw Error('Saved paint geometry is incomplete.');
 return g;
}
export function validateProjectSnapshot(project){
 const model=project.model,c=project.cache;
 if(!model||!Number.isInteger(model.triangleCount)||model.triangleCount<1||model.triangleCount>16777216)throw Error('Invalid project mesh.');
 validatePackedGeometry(model.geometry,model.triangleCount);
 if(model.polygonIds&&(!(model.polygonIds instanceof Uint32Array)||model.polygonIds.length!==model.triangleCount))throw Error('Invalid saved polygon IDs.');
 if(!Array.isArray(project.layers)||project.layers.length>1024||![256,512,1024,2048].includes(project.resolution))throw Error('Invalid project layer or resolution data.');
 if(!c){if(project.baked)throw Error('Saved mesh maps are missing.');return project;}
 if(!project.baked)throw Error('Unexpected mesh-map cache.');
 validatePackedGeometry(c.bakeGeometry||model.geometry,model.triangleCount,true);
 const size=project.resolution;
 function map(record,expected=size){
  if(!dims(record)||record.width!==expected||record.height!==expected||
    !((record.type==='half'&&record.data instanceof Uint16Array)||(record.type==='byte'&&record.data instanceof Uint8Array))||
    record.data.length!==expected*expected*4)throw Error('Invalid cached GPU map.');
 }
 for(const name of MAP_REQUIRED)if(!c.maps?.[name])throw Error('Cached '+name+' map is missing.');
 for(const [name,record] of Object.entries(c.maps)){
  if(![...MAP_REQUIRED,...MAP_OPTIONAL].includes(name))throw Error('Unknown cached mesh map.');
  map(record,['ao','bentNormal','thickness'].includes(name)?Math.max(128,size/2):size);
  if(record.type!==(['edgeAngles','cavity'].includes(name)?'byte':'half'))throw Error('Incorrect saved map precision for '+name);
 }
 if(project.layers.some(l=>l.projection==='triplanar'&&l.textureMaps?.normal)&&!c.maps.tangent)throw Error('Saved triplanar tangent map is missing.');
 const edgeKeys=Object.keys(c.edgeMaps||{});if(edgeKeys.length>12)throw Error('Too many edge caches.');
 for(const [key,record] of Object.entries(c.edgeMaps||{})){
  const [angle,res]=key.split(':').map(Number);
  if(!/^\d+:\d+$/.test(key)||angle<0||angle>180||![size,Math.min(size,512)].includes(res))throw Error('Invalid edge cache key.');
  map(record,res);
 }
 for(const name of ['features','runoff','uvSeams']){
  const a=c.atlases?.[name];
  if(!dims(a)||a.width>65536||a.height>65536||!(a.data instanceof Float32Array)||a.data.length!==a.width*a.height*4)throw Error('Invalid '+name+' cache.');
 }
 for(const [id,pair] of Object.entries(c.weather||{})){
  if(!project.layers.some(l=>l.id===id&&l.weather))throw Error('Missing weathering layer.');
  for(const field of ['damage','climate','deposits']){
   if(field==='deposits'&&!pair.deposits)continue;
   const record=pair[field];if(![256,512,1024,2048].includes(record?.width)||record.type!=='half'||record.width!==pair.damage.width)throw Error('Invalid weathering state.');
   map(record,record.width);
  }
 }
 for(const record of [...Object.values(c.paint||{}),...Object.values(c.effectPaint||{})])map(record);
 return project;
}
