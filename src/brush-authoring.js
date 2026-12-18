import * as THREE from 'three';
import {BRUSH_PRESETS,spacedDabs} from './brush-presets.js';

export const BRUSH_LIBRARY_KEY='peent3d.brush-library.v1';
export const TIP_SIZE=128;
export const TIP_SHAPES=['Round','Ragged chalk','Linear scratch','Square','Speckle cluster','Bristles','Image tip'];
export const TEXTURES=['Grain','Clouds','Cells','Fibers'];
export const BRUSH_DEFAULTS=Object.freeze({
 id:'soft',name:'Soft round',shape:0,radius:.17,screenSize:56,hardness:.17,strength:.48,spacing:.23,
 roundness:1,angle:0,sizeJitter:0,minSize:.15,sizePressure:false,angleJitter:0,angleDirection:false,
 roundnessJitter:0,minRoundness:.25,roundnessPressure:false,flipX:false,flipY:false,
 scatter:0,bothAxes:true,count:1,countJitter:0,
 grain:0,textureType:0,textureScale:4,
 dual:false,dualShape:4,dualSize:.65,dualSpacing:.35,dualScatter:.3,dualCount:2,dualMode:'multiply',
 flowJitter:0,flowPressure:true,smoothing:0,
 tipImage:null,tipInvert:false
});
const limits={
 shape:[0,6,1],radius:[.005,.6],screenSize:[4,600,1],hardness:[.01,.99],strength:[.02,1],spacing:[.07,1.5],
 roundness:[.05,1],angle:[-180,180],sizeJitter:[0,1],minSize:[.05,1],angleJitter:[0,1],
 roundnessJitter:[0,1],minRoundness:[.05,1],scatter:[0,10],count:[1,8,1],countJitter:[0,1],
 grain:[0,1],textureType:[0,3,1],textureScale:[.5,20],
 dualShape:[0,5,1],dualSize:[.1,2],dualSpacing:[0,1],dualScatter:[0,1],dualCount:[1,8,1],flowJitter:[0,1],smoothing:[0,.9]
};
const bools=['sizePressure','angleDirection','roundnessPressure','flipX','flipY','bothAxes','dual','flowPressure','tipInvert'];
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const finite=(v,f)=>Number.isFinite(v)?v:f;
const validImage=value=>typeof value==='string'&&value.length===Math.ceil(TIP_SIZE*TIP_SIZE/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(value);
export function normalizeBrush(input={}){
 const b={...BRUSH_DEFAULTS};
 b.id=String(input.id||b.id).trim().slice(0,100);
 b.name=String(input.name||b.name).trim().slice(0,80)||'Untitled brush';
 for(const [key,[lo,hi,integer]] of Object.entries(limits)){
   const fallback=key==='screenSize'?Math.round(finite(input.radius,b.radius)*330):key==='scatter'?finite(input.jitter,b.scatter):b[key];
   const v=clamp(finite(input[key],fallback),lo,hi);b[key]=integer?Math.round(v):v;
 }
 for(const key of bools)if(typeof input[key]==='boolean')b[key]=input[key];
 if(['multiply','max','subtract'].includes(input.dualMode))b.dualMode=input.dualMode;
 b.tipImage=validImage(input.tipImage)?input.tipImage:null;
 if(b.shape===6&&!b.tipImage)b.shape=0;
 return b;
}
export const BUILTIN_BRUSHES=Object.freeze([
 ...BRUSH_PRESETS.map(normalizeBrush),
 normalizeBrush({id:'stipple',name:'Stipple',shape:4,radius:.075,hardness:.9,strength:.8,spacing:.42,scatter:.6,count:3,sizeJitter:.55,angleJitter:1}),
 normalizeBrush({id:'bristle',name:'Dry bristles',shape:5,radius:.16,roundness:.4,hardness:.8,grain:.25,textureType:3,angleDirection:true}),
 normalizeBrush({id:'square',name:'Flat square',shape:3,radius:.12,hardness:.95,roundness:.6,angle:20,strength:.9})
]);
export function parseBrushLibrary(raw){
 try{
   const data=typeof raw==='string'?JSON.parse(raw):raw;
   if(data?.format!=='peent3d-brush-library'||data.version!==1||!Array.isArray(data.brushes))return [];
   const seen=new Set(),out=[];
   for(const input of data.brushes.slice(0,80)){
     if(!input||typeof input!=='object'||!/^brush-[a-z0-9_-]{5,94}$/i.test(input.id)||seen.has(input.id))continue;
     const b=normalizeBrush(input);seen.add(b.id);out.push(b);
   }
   return out;
 }catch{return [];}
}
export function encodeBrushLibrary(brushes){
 if(!Array.isArray(brushes)||brushes.length>80)throw Error('The gallery supports up to 80 custom brushes.');
 const clean=parseBrushLibrary({format:'peent3d-brush-library',version:1,brushes});
 if(clean.length!==brushes.length)throw Error('Invalid or duplicate brush preset ID');
 return JSON.stringify({format:'peent3d-brush-library',version:1,brushes:clean});
}
export function newBrushPreset(brush,name){
 return normalizeBrush({...brush,id:'brush-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10),name});
}
const hash=(x,y)=>{const a=Math.sin(x*127.1+y*311.7+19.19)*43758.5453;return a-Math.floor(a);};
const smooth=(a,b,t)=>{const x=clamp((t-a)/Math.max(1e-6,b-a));return x*x*(3-2*x);};
function noise(x,y){
 const ix=Math.floor(x),iy=Math.floor(y),fx=smooth(0,1,x-ix),fy=smooth(0,1,y-iy);
 return (hash(ix,iy)*(1-fx)+hash(ix+1,iy)*fx)*(1-fy)+(hash(ix,iy+1)*(1-fx)+hash(ix+1,iy+1)*fx)*fy;
}
const specks=Array.from({length:26},(_,i)=>({x:(hash(i,1)-.5)*1.6,y:(hash(i,2)-.5)*1.6,r:.045+hash(i,3)*.10}));
function shapeValue(shape,x,y,hardness,image,invert=false){
 const r=shape===3?Math.max(Math.abs(x),Math.abs(y)):Math.hypot(x,y);
 if(shape===6&&image){
   if(Math.max(Math.abs(x),Math.abs(y))>1)return 0;
   const ix=clamp(Math.floor((x*.5+.5)*TIP_SIZE),0,TIP_SIZE-1),iy=clamp(Math.floor((y*.5+.5)*TIP_SIZE),0,TIP_SIZE-1);
   const v=image[iy*TIP_SIZE+ix]/255;return invert?1-v:v;
 }
 if(r>=1)return 0;
 let mask=1-smooth(hardness,1,r);
 if(shape===1)mask*=smooth(.20,.69,noise(x*17+10,y*17-4)*.7+noise(x*39,y*39)*.3);
 else if(shape===2)mask*=(1-smooth(.06,.30,Math.abs(y)+.07*Math.sin(x*35)))*(1-smooth(.8,1,Math.abs(x)));
 else if(shape===4){
   let spots=0;for(const p of specks){const q=Math.hypot(x-p.x,y-p.y)/p.r;spots=Math.max(spots,1-smooth(hardness,1,q));}
   mask*=spots;
 }else if(shape===5)mask*=smooth(.30,.75,noise(x*3+12,y*32-2));
 return mask;
}
function textureValue(type,x,y,scale){
 const s=scale*5;
 if(type===1)return smooth(.16,.76,.7*noise(x*s*.25+3,y*s*.25)+.3*noise(x*s,y*s));
 if(type===2){const n=noise(x*s,y*s);return 1-smooth(.43,.58,n);}
 if(type===3)return smooth(.2,.72,noise(x*s*.23,y*s*2.7));
 return smooth(.18,.78,noise(x*s,y*s));
}
export function brushTipKey(b){
 return JSON.stringify([b.shape,b.hardness,b.grain,b.textureType,b.textureScale,b.dual,b.dualShape,b.dualSize,b.dualSpacing,b.dualScatter,b.dualCount,b.dualMode,b.tipImage,b.tipInvert]);
}
export function generateBrushTip(input){
 const b=normalizeBrush(input);
 const data=new Uint8Array(TIP_SIZE*TIP_SIZE),image=b.tipImage?Uint8Array.from(atob(b.tipImage),c=>c.charCodeAt(0)):null;
 const second=Array.from({length:b.dualCount},(_,i)=>({x:(i-(b.dualCount-1)/2)*b.dualSpacing*2/b.dualCount+(hash(i,33)-.5)*b.dualScatter*2,y:(hash(i,49)-.5)*b.dualScatter*2}));
 for(let y=0;y<TIP_SIZE;y++)for(let x=0;x<TIP_SIZE;x++){
   const u=(x+.5)/TIP_SIZE*2-1,v=(y+.5)/TIP_SIZE*2-1;
   let alpha=shapeValue(b.shape,u,v,b.hardness,image,b.tipInvert);
   if(b.grain>0)alpha*=1-b.grain+b.grain*textureValue(b.textureType,u,v,b.textureScale);
   if(b.dual){
     let secondary=0;for(const p of second)secondary=Math.max(secondary,shapeValue(b.dualShape,(u-p.x)/b.dualSize,(v-p.y)/b.dualSize,b.hardness,null));
     alpha=b.dualMode==='max'?Math.max(alpha,secondary):b.dualMode==='subtract'?alpha*(1-secondary):alpha*secondary;
   }
   data[y*TIP_SIZE+x]=Math.round(clamp(alpha)*255);
 }
 return data;
}
// Stable random per stamp index: splitting a stroke over RAF/GPU batches
// does not restart its jitter sequence.
function rand(seed,index,channel){return hash(seed+index*.731,channel+index*.217);}
function frame(normal){
 const tangent=new THREE.Vector3().crossVectors(normal,Math.abs(normal.y)<.95?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0)).normalize();
 return [tangent,new THREE.Vector3().crossVectors(normal,tangent).normalize()];
}
export function expandBrushDabs(base,settings,radius,{seed=1,index=0,previous=null,screen=false}={}){
 const b=settings,out=[];
 for(let i=0;i<base.length;i++){
   const d=base[i],ordinal=index+i,pressure=d.pressure??1;
   const [axis,lateral]=screen?[new THREE.Vector3(1,0,0),new THREE.Vector3(0,1,0)]:frame(d.normal);
   const prior=i>0?base[i-1]:previous,after=base[i+1];
   const dir=prior?d.point.clone().sub(prior.point):after?after.point.clone().sub(d.point):axis.clone();
   dir.addScaledVector(d.normal,-dir.dot(d.normal));if(dir.lengthSq()<1e-8)dir.copy(axis);else dir.normalize();
   const across=new THREE.Vector3().crossVectors(d.normal,dir).normalize();
   const direction=Math.atan2(dir.dot(lateral),dir.dot(axis));
   const count=Math.max(1,Math.round(b.count*(1-b.countJitter*rand(seed,ordinal,1))));
   for(let j=0;j<count;j++){
     const n=ordinal*8+j,r=k=>rand(seed,n,k);
     let scale=Math.max(b.minSize,1-b.sizeJitter*r(2));
     if(b.sizePressure)scale=Math.max(b.minSize,scale*(b.minSize+(1-b.minSize)*pressure));
     let aspect=b.roundness*Math.max(b.minRoundness,1-b.roundnessJitter*r(3));
     if(b.roundnessPressure)aspect=Math.max(b.roundness*b.minRoundness,aspect*(b.minRoundness+(1-b.minRoundness)*pressure));
     const angle=b.angle*Math.PI/180+(b.angleDirection?direction:0)+(r(4)*2-1)*Math.PI*b.angleJitter;
     const point=d.point.clone();
     if(b.scatter>0){
       const spread=radius*2*b.scatter;
       point.addScaledVector(across,(r(5)*2-1)*spread);
       if(b.bothAxes)point.addScaledVector(dir,(r(6)*2-1)*spread);
     }
     out.push({point,normal:d.normal,pressure:b.flowPressure?pressure:1,
       tip:[scale*(b.flipX&&r(7)>.5?-1:1),Math.max(.025,aspect)*(b.flipY&&r(8)>.5?-1:1),angle,1-b.flowJitter*r(9)]});
   }
 }
 return out;
}
export function previewDabs(settings,width,height,{thumbnail=false}={}){
 const b=normalizeBrush(settings),radius=clamp(b.screenSize*.5,thumbnail?4:6,Math.max(5,height/(2.8+3*b.scatter)));
 const dabs=[];let previous=null,index=0;
 const start=width*.12,end=width*.88,steps=Math.max(60,Math.ceil(width*.9));
 for(let i=0;i<=steps;i++){
   const t=i/steps,p={point:new THREE.Vector3(start+(end-start)*t,height*.5+Math.sin(t*Math.PI*2)*height*.11,0),normal:new THREE.Vector3(0,0,1),pressure:.3+.7*Math.sin(Math.PI*t)};
   if(b.smoothing>0&&previous&&i<steps)p.point.lerpVectors(previous.point,p.point,1-b.smoothing);
   const base=spacedDabs(previous,p,radius,b.spacing,{max:96});
   if(base.length){dabs.push(...expandBrushDabs(base,b,radius,{seed:12,index,previous,screen:true}));index+=base.length;previous=p;}
 }
 return {radius,dabs};
}
