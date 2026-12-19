import * as THREE from 'three';
import {floatAtlas,writeHeader} from './atlas.js';

// A geometric UV seam is two triangle sides that share the same 3D edge on
// the SAME mesh, but differ in UV coordinates. Only smooth geometric edges
// are stitched; actual creases and disconnected objects are never blended.
const PAIR_TOLERANCE=1e-5;
const SMOOTH_SEAM_DOT=Math.cos(5*Math.PI/180);
const key=(p,mesh)=>mesh+'|'+[p.x,p.y,p.z].map(v=>Math.round(v*100000)).join(',');
const read=(attr,i,dimension=3)=>dimension===3
  ?new THREE.Vector3().fromBufferAttribute(attr,i)
  :new THREE.Vector2().fromBufferAttribute(attr,i);
const EDGE_CORNERS=[[0,1,2],[1,2,0],[2,0,1]];
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));

export function mapAcrossUVSeam(seam,point,worldDistance=0,minInset=0){
 const edge=seam.worldB.clone().sub(seam.worldA);
 const t=clamp(point.clone().sub(seam.worldA).dot(edge)/Math.max(1e-15,edge.lengthSq()),0,1);
 const uv=seam.targetA.clone().lerp(seam.targetB,t);
 const inset=Math.min(seam.targetUVAltitude*.28,
   Math.max(worldDistance/Math.max(seam.targetWorldAltitude,1e-8)*seam.targetUVAltitude,minInset));
 return uv.addScaledVector(seam.targetInward,inset);
}
export function buildUVSeamAtlas(geometry,{flowLinks=false,weldPrecision=1e5,maxTextureSize=16384}={}){
 const p=geometry.getAttribute('position'),uv=geometry.getAttribute('uv');
 const mesh=geometry.getAttribute('aMeshId');
 if(!p||!uv||p.count%3)throw Error('UV seam fix requires nonindexed triangle geometry and UVs.');
 const triangleCount=p.count/3,edgePairs=new Map(),faces=[];
 const edgeKey=(a,b,meshID)=>{
   const ka=key(a,meshID),kb=key(b,meshID);
   return ka<kb?ka+'~'+kb:kb+'~'+ka;
 };
 for(let t=0;t<triangleCount;t++){
   const vertices=[0,1,2].map(i=>read(p,t*3+i));
   const coords=[0,1,2].map(i=>read(uv,t*3+i,2));
   const a=vertices[1].clone().sub(vertices[0]),b=vertices[2].clone().sub(vertices[0]);
   const cross=a.clone().cross(b);
   const uvA=coords[1].clone().sub(coords[0]),uvB=coords[2].clone().sub(coords[0]);
   const uvArea=Math.abs(uvA.cross(uvB));
   const surfaceScale=Math.sqrt(Math.max(1e-12,cross.length())/Math.max(1e-12,uvArea));
   const face={vertices,coords,meshID:mesh?mesh.getX(t*3):0,
     surfaceScale,normal:cross.normalize(),seams:[]};
   faces.push(face);
   for(let k=0;k<3;k++){
     const [a,b,opp]=EDGE_CORNERS[k],wa=vertices[a],wb=vertices[b];
     const edge=edgeKey(wa,wb,face.meshID);
     if(!edgePairs.has(edge))edgePairs.set(edge,[]);
     edgePairs.get(edge).push({t,k,wa,wb,ua:coords[a],ub:coords[b],other:coords[opp],
       oppWorld:vertices[opp],meshID:face.meshID});
   }
 }
 let seams=0,nonManifold=0,degenerate=0,hardEdges=0;
 const links=[];
 for(const pair of edgePairs.values()){
   if(pair.length!==2){if(pair.length>2)nonManifold++;continue;}
   const [a,b]=pair;
   if(a.meshID!==b.meshID)continue;
   const aligned=a.wa.distanceToSquared(b.wa)<1e-8;
   const targetA=aligned?b.ua:b.ub,targetB=aligned?b.ub:b.ua;
   const sameUV=a.ua.distanceToSquared(targetA)<PAIR_TOLERANCE**2
     &&a.ub.distanceToSquared(targetB)<PAIR_TOLERANCE**2;
   if(sameUV)continue;
   // Do not blend over a real geometric crease or malformed face. This is
   // just a numerical correction for smooth UV cuts, not an edge detector.
   const hard=faces[a.t].normal.dot(faces[b.t].normal)<SMOOTH_SEAM_DOT;
   if(hard){hardEdges++;if(!flowLinks)continue;}
   const push=(source,target)=>{
     const corresponding=source.wa.distanceToSquared(target.wa)<1e-8;
     const va=corresponding?target.ua:target.ub;
     const vb=corresponding?target.ub:target.ua;
     const edgeUV=vb.clone().sub(va);
     const perp=new THREE.Vector2(-edgeUV.y,edgeUV.x);
     if(perp.lengthSq()<1e-12){degenerate++;return;}
     perp.normalize();
     if(target.other.clone().sub(va).dot(perp)<0)perp.negate();
     const targetUVAltitude=target.other.clone().sub(va).dot(perp);
     const worldVector=target.wb.clone().sub(target.wa),offset=target.oppWorld.clone().sub(target.wa);
     const height=offset.clone().sub(worldVector.multiplyScalar(offset.dot(worldVector)/Math.max(worldVector.lengthSq(),1e-12))).length();
     if(height<1e-7||targetUVAltitude<1e-7){degenerate++;return;}
     const seam={
       worldA:source.wa,worldB:source.wb,targetA:va,targetB:vb,
       targetInward:perp,targetUVAltitude,targetWorldAltitude:height,
       hard,sourceTriangle:source.t,targetTriangle:target.t
     };
     faces[source.t].seams.push(seam);
     links.push(seam);
   };
   push(a,b);push(b,a);
   seams++;
 }
 // One RGBA header and 4 texels per triangle boundary edge. A source
 // triangle has at most 3 physically connected UV seams.
 edgePairs.clear();
 let texels=triangleCount;
 for(const face of faces)texels+=Math.min(3,face.seams.length)*4;
 const atlas=floatAtlas(texels,maxTextureSize),packed=atlas.texture.image.data;
 const vec=(offset,a,b,c,d)=>packed.set([a,b,c,d],offset*4);
 let cursor=triangleCount;
 for(let t=0;t<triangleCount;t++){
   const face=faces[t],count=Math.min(3,face.seams.length);
   writeHeader(packed,t,count,cursor);
   for(let k=0;k<count;k++){
     const s=face.seams[k],base=cursor+k*4;
     vec(base,s.worldA.x,s.worldA.y,s.worldA.z,s.hard?-face.surfaceScale:face.surfaceScale);
     vec(base+1,s.worldB.x,s.worldB.y,s.worldB.z,s.targetWorldAltitude);
     vec(base+2,s.targetA.x,s.targetA.y,s.targetB.x,s.targetB.y);
     vec(base+3,s.targetInward.x,s.targetInward.y,s.targetUVAltitude,s.targetTriangle);
   }
   cursor+=count*4;
 }
 return {...atlas,stats:{pairedEdges:seams,directionalLinks:links.length,
     nonManifold,degenerate,hardEdges,triangleCount},links};
}
