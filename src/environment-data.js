import {DataUtils,HalfFloatType} from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {EXRLoader} from 'three/addons/loaders/EXRLoader.js';

export const MAX_DOME_BYTES=256*1024*1024;
export const MAX_DOME_WIDTH=2048;
export const DOME_PRESETS=[['studio','Studio softboxes'],['overcast','Overcast sky'],['sunset','Warm sunset'],['classic','Classic lamps']];
export const LIGHT_DEFAULTS={source:'studio',intensity:1,rotation:0,exposure:1.15,visible:false,blur:0};
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export function normalizeLighting(value={}){
 const number=(key,min,max)=>Number.isFinite(value[key])?clamp(value[key],min,max):LIGHT_DEFAULTS[key];
 return {source:typeof value.source==='string'?value.source:'studio',intensity:number('intensity',0,4),rotation:number('rotation',-180,180),exposure:number('exposure',0,3),visible:value.visible===true,blur:number('blur',0,1)};
}
function validateDimensions(width,height){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<64||height<32||Math.abs(width/height-2)>.03)throw Error('Choose a 2:1 equirectangular HDR or EXR panorama (64 × 32 or larger).');
 if(width*height>40000000)throw Error('Dome is too large; use an 8K or smaller panorama.');
 return {width,height};
}
export function readDomeHeader(buffer,name){
 if(!buffer.byteLength||buffer.byteLength>MAX_DOME_BYTES)throw Error('Choose an HDR or EXR file under 256 MB.');
 if(/\.hdr$/i.test(name)){
  const header=new TextDecoder().decode(buffer.slice(0,65536));
  const match=header.match(/(?:^|\n)-Y (\d+) \+X (\d+)(?:\r?\n)/);
  if(!header.startsWith('#?')||!match)throw Error('Invalid Radiance HDR panorama.');
  return validateDimensions(Number(match[2]),Number(match[1]));
 }
 if(!/\.exr$/i.test(name))throw Error('Supported formats are .hdr and .exr.');
 const v=new DataView(buffer);if(v.byteLength<9||v.getUint32(0,true)!==20000630)throw Error('Invalid OpenEXR panorama.');
 const flags=v.getUint32(4,true);if(flags&0x1800)throw Error('Deep or multipart OpenEXR is not supported.');
 let p=8;
 const str=()=>{let s='';while(p<v.byteLength&&p<1048576){const c=v.getUint8(p++);if(c===0)return s;s+=String.fromCharCode(c);}throw Error('Invalid EXR header.');};
 while(p<v.byteLength&&p<1048576){
  const key=str();if(!key)break;const type=str();
  if(p+4>v.byteLength)break;
  const n=v.getUint32(p,true);p+=4;
  if(n>v.byteLength-p)break;
  if(key==='dataWindow'&&type==='box2i'&&n===16)return validateDimensions(v.getInt32(p+8,true)-v.getInt32(p,true)+1,v.getInt32(p+12,true)-v.getInt32(p+4,true)+1);
  p+=n;
 }
 throw Error('EXR data window is missing or invalid.');
}
// Resample radiance in linear light, not gamma-encoded display colors.
export function downsampleDome(data,width,height,maxWidth=MAX_DOME_WIDTH){
 const w=Math.min(width,maxWidth),h=Math.max(1,Math.round(height*w/width));
 const channels=data.length/(width*height);
 if(![1,2,3,4].includes(channels))throw Error('Unsupported HDR channel layout.');
 const result=new Uint16Array(w*h*4),one=DataUtils.toHalfFloat(1);
 const half=data instanceof Uint16Array;
 const read=(i)=>{const x=half?DataUtils.fromHalfFloat(data[i]):data[i];return Number.isNaN(x)||x<=0?0:Math.min(x,65504);};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const x0=Math.floor(x*width/w),x1=Math.floor((x+1)*width/w),y0=Math.floor(y*height/h),y1=Math.floor((y+1)*height/h);
  let r=0,g=0,b=0;
  for(let sy=y0;sy<y1;sy++)for(let sx=x0;sx<x1;sx++){
   const k=(sy*width+sx)*channels;
   r+=read(k);g+=read(k+(channels>=3?1:0));b+=read(k+(channels>=3?2:0));
  }
  const n=(x1-x0)*(y1-y0),i=(y*w+x)*4;
  result[i]=DataUtils.toHalfFloat(r/n);result[i+1]=DataUtils.toHalfFloat(g/n);result[i+2]=DataUtils.toHalfFloat(b/n);result[i+3]=one;
 }
 return {width:w,height:h,data:result};
}
export function decodeDome(buffer,name){
 const {width,height}=readDomeHeader(buffer,name),hdr=/\.hdr$/i.test(name);
 const parsed=(hdr?new HDRLoader():new EXRLoader()).setDataType(HalfFloatType).parse(buffer);
 if(parsed.width!==width||parsed.height!==height)throw Error('Panorama dimensions do not match its header.');
 return {...downsampleDome(parsed.data,width,height),flipY:hdr,originalWidth:width,originalHeight:height};
}
// Original synthetic, high-dynamic-range light rigs: energy in the panels/sun
// exceeds 1.0, so rough and polished materials respond differently.
export function makePresetDome(preset){
 const width=512,height=256,data=new Uint16Array(width*height*4);
 const lamps=preset==='studio'?[[.8,.6,.35,18,.075,[1,.91,.8]],[-.8,.4,-.4,11,.10,[.65,.8,1]],[.05,.95,-.2,8,.12,[1,1,1]]]:
  preset==='sunset'?[[.85,.22,.46,60,.002,[1,.47,.16]]]:[];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const t=(y+.5)/height*Math.PI,p=(x+.5)/width*Math.PI*2-Math.PI;
  const dx=Math.cos(p)*Math.sin(t),dy=Math.cos(t),dz=Math.sin(p)*Math.sin(t),sky=Math.max(0,dy);
  let c=preset==='studio'?[.11+.18*sky,.13+.18*sky,.16+.18*sky]:
   preset==='overcast'?[.20+.95*sky,.23+1.00*sky,.28+1.14*sky]:
   [.12+.30*sky,.08+.41*sky,.09+.73*sky];
  if(preset==='sunset'){const horizon=Math.exp(-Math.abs(dy)*12);c[0]+=.75*horizon;c[1]+=.22*horizon;c[2]+=.08*horizon;}
  if(dy<0)c=c.map(v=>v*(.65+.35*(1+dy)));
  for(const [lx,ly,lz,power,spread,tint] of lamps){
   const dot=(dx*lx+dy*ly+dz*lz)/Math.hypot(lx,ly,lz);
   const v=power*Math.exp((dot-1)/spread);c=c.map((n,k)=>n+v*tint[k]);
  }
  const i=(y*width+x)*4;for(let k=0;k<3;k++)data[i+k]=DataUtils.toHalfFloat(c[k]);data[i+3]=DataUtils.toHalfFloat(1);
 }
 return {width,height,data,flipY:true};
}
