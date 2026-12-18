import * as THREE from 'three';

export const BRUSH_PRESETS=Object.freeze([
 {id:'soft',name:'Soft round',shape:0,radius:.17,hardness:.17,strength:.48,spacing:.23,grain:0,jitter:0},
 {id:'hard',name:'Hard round',shape:0,radius:.09,hardness:.90,strength:.90,spacing:.14,grain:0,jitter:0},
 {id:'chalk',name:'Chipped / chalk',shape:1,radius:.13,hardness:.55,strength:.71,spacing:.16,grain:.95,jitter:.24},
 {id:'spatter',name:'Spattered dirt',shape:1,radius:.19,hardness:.76,strength:.65,spacing:.32,grain:1,jitter:.58},
 {id:'scratch',name:'Linear scratch',shape:2,radius:.065,hardness:.75,strength:.72,spacing:.12,grain:1,jitter:.03},
 {id:'detail',name:'Fine detail',shape:0,radius:.028,hardness:.78,strength:.6,spacing:.17,grain:0,jitter:0}
]);
export const DEFAULT_BRUSH_PRESET='soft';
export const findBrushPreset=id=>BRUSH_PRESETS.find(p=>p.id===id)||BRUSH_PRESETS[0];
export const strokePressure=(event)=>event?.pointerType==='pen'
 ?Math.min(1,Math.max(.05,Number(event.pressure)||.05)):1;
function randomUnit(seed){
 const n=Math.sin(seed*127.1+78.233)*43758.5453;
 return n-Math.floor(n);
}
// Screen projection uses logical pixels, independent of zoom, DPR and
// texture resolution. Reuse the same spacing, jitter and pressure machinery
// on a 2D screen plane instead of interpolating across a 3D crease.
export function screenBrushHit(event,rect){
 if(!rect?.width||!rect?.height)return null;
 return {point:new THREE.Vector3(event.clientX-rect.left,rect.bottom-event.clientY,0),
   normal:new THREE.Vector3(0,0,1),pressure:strokePressure(event)};
}
export function spacedDabs(from,to,radius,spacingFactor=.22,{
 max=48,jitter=0,seed=1
}={}){
 if(!to?.point||!to.normal)return [];
 if(!from?.point)return [{...to}];
 const length=from.point.distanceTo(to.point);
 const spacing=Math.max(.001,Math.max(.006,radius)*Math.max(.07,spacingFactor));
 if(length<spacing)return [];
 const count=Math.max(1,Math.min(max,Math.ceil(length/spacing)));
 const result=[];
 for(let i=1;i<=count;i++){
   const t=i/count;
   const point=new THREE.Vector3().lerpVectors(from.point,to.point,t);
   const normal=new THREE.Vector3().lerpVectors(from.normal,to.normal,t).normalize();
   if(jitter>0){
     const x=randomUnit(seed+i*2)-.5,y=randomUnit(seed+i*2+1)-.5;
     const tangent=new THREE.Vector3().crossVectors(normal,Math.abs(normal.y)<.9
       ?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0)).normalize();
     const bitangent=new THREE.Vector3().crossVectors(normal,tangent).normalize();
     point.addScaledVector(tangent,x*2*radius*jitter);
     point.addScaledVector(bitangent,y*2*radius*jitter);
   }
   result.push({point,normal,pressure:(from.pressure??1)*(1-t)+(to.pressure??1)*t});
 }
 return result;
}
