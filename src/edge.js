import * as THREE from 'three';
import {floatAtlas,writeHeader} from './atlas.js';
import {buildBoundsTree} from './spatial-tree.js';

const EPS = 1e-9;
function coordinateKey(position, index) {
  return [
    position.getX(index), position.getY(index), position.getZ(index)
  ].map(x=>Math.round(x*100000)).join(',');
}
export function classifyEdge(faceNormal, otherPoint, edgePoint, adjacentNormal) {
  if(faceNormal.lengthSq()<.5||adjacentNormal.lengthSq()<.5)return 0;
  const angle = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(faceNormal.dot(adjacentNormal),-1,1)));
  if(angle<0.5)return 0;
  const orientation=faceNormal.dot(otherPoint.clone().sub(edgePoint));
  if(Math.abs(orientation)<EPS)return 0;
  return orientation<0 ? angle : -angle; // convex positive, concave negative for consistent outward winding
}
/**
 * Build physically scaled edge metrics from polygon adjacency (not smoothed vertex normals).
 *
 * aEdgeAngles: three signed dihedral angles in DEGREES, each opposite one corner.
 * aEdgeAltitude: triangle world-space altitudes for the corresponding opposite edge.
 * aBarycentric: per-corner barycentric coordinates interpolated during UV rasterization.
 * UV seams are ignored in adjacency lookup: only 3D positions identify shared edges.
 */
export function addTopologyEdgeData(geometry) {
  const position=geometry.getAttribute('position');
  if(!position || position.count%3)throw Error('Nonindexed triangle geometry required');
  const count=position.count/3,mesh=geometry.getAttribute('aMeshId');
  const faces=[];
  const edges=new Map();
  const p=(i)=>new THREE.Vector3().fromBufferAttribute(position,i);
  const key=Array.from({length:position.count},(_,i)=>(mesh?mesh.getX(i)+'|':'')+coordinateKey(position,i));
  const opposite=[[1,2],[2,0],[0,1]];
  for(let t=0;t<count;t++){
    const verts=[p(t*3),p(t*3+1),p(t*3+2)];
    const cross=verts[1].clone().sub(verts[0]).cross(verts[2].clone().sub(verts[0]));
    const twiceArea=cross.length();
    const normal=twiceArea>EPS?cross.clone().divideScalar(twiceArea):new THREE.Vector3();
    const face={verts,normal,altitude:[0,0,0],angles:[0,0,0]};
    faces.push(face);
    for(let e=0;e<3;e++){
      const [a,b]=opposite[e];
      const length=verts[a].distanceTo(verts[b]);
      face.altitude[e]=length>EPS?twiceArea/length:0;
      const ka=key[t*3+a],kb=key[t*3+b];
      const edgeKey=ka<kb?ka+'|'+kb:kb+'|'+ka;
      if(twiceArea<=EPS||ka===kb)continue;
      if(!edges.has(edgeKey))edges.set(edgeKey,[]);
      edges.get(edgeKey).push({triangle:t,opposite:e,third:verts[e],start:ka,end:kb});
    }
  }
  for(const shared of edges.values()){
    // Two distinct faces with opposing edge traversal form a manifold edge.
    // Open borders, degenerate faces and ambiguous/inconsistently wound welds
    // are not physical convex/concave features.
    if(shared.length!==2)continue;
    const [a,b]=shared;
    if(a.triangle===b.triangle||a.start!==b.end||a.end!==b.start)continue;
    for(const [entry,other] of [[a,b],[b,a]]){
      const face=faces[entry.triangle];
      const edgePoint=face.verts[opposite[entry.opposite][0]];
      face.angles[entry.opposite]=classifyEdge(face.normal,other.third,edgePoint,faces[other.triangle].normal);
    }
  }
  const angleValues=new Float32Array(position.count*3);
  const altitudeValues=new Float32Array(position.count*3);
  const bary=new Float32Array(position.count*3);
  const geometricNormals=new Float32Array(position.count*3);
  let convex=0,concave=0;
  for(let t=0;t<count;t++){
    const face=faces[t];
    for(let c=0;c<3;c++){
      const i=t*3+c;
      angleValues.set(face.angles,i*3);
      geometricNormals.set(face.normal.lengthSq()>.5?[face.normal.x,face.normal.y,face.normal.z]:[0,1,0],i*3);
      altitudeValues.set(face.altitude,i*3);
      bary.set([+(c===0),+(c===1),+(c===2)],i*3);
    }
    convex+=face.angles.filter(x=>x>0.5).length;
    concave+=face.angles.filter(x=>x<-.5).length;
  }
  geometry.setAttribute('aGeometricNormal',new THREE.BufferAttribute(geometricNormals,3));
  geometry.setAttribute('aEdgeAngles',new THREE.BufferAttribute(angleValues,3));
  geometry.setAttribute('aEdgeAltitude',new THREE.BufferAttribute(altitudeValues,3));
  geometry.setAttribute('aBarycentric',new THREE.BufferAttribute(bary,3));
  return {convex:Math.round(convex/2),concave:Math.round(concave/2),uniqueEdges:edges.size};
}

/**
 * Surface-aware spatial feature-edge atlas.
 * A UV seam is never added as a feature: edges are welded by 3D coordinates
 * within each mesh, and only signed non-coplanar dihedrals become candidates.
 * Each triangle receives nearby actual 3D segments; the GPU computes exact
 * point-to-finite-segment distance at the texel's 3D surface position.
 */
export const EDGE_CANDIDATES = 24;
export function buildEdgeNeighborhood(geometry,{maxDistance=.32,candidates=EDGE_CANDIDATES,maxTextureSize=16384}={}){
  const pos=geometry.getAttribute('position');
  const mesh=geometry.getAttribute('aMeshId');
  const keys=Array.from({length:pos.count},(_,i)=>(mesh?mesh.getX(i)+'|':'')+coordinateKey(pos,i));
  const edgeMap=new Map(), triCount=pos.count/3, triBounds=new Float32Array(triCount*6);
  const opposite=[[1,2],[2,0],[0,1]];
  for(let t=0;t<triCount;t++){
    const pts=[0,1,2].map(c=>new THREE.Vector3().fromBufferAttribute(pos,t*3+c));
    const n=pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0]));
    if(n.length()>EPS)n.normalize();else n.set(0,0,0);
    const box=new THREE.Box3().setFromPoints(pts);
    triBounds.set([box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z],t*6);
    for(let k=0;k<3;k++){
      const [a,b]=opposite[k],aKey=keys[t*3+a],bKey=keys[t*3+b];
      const id=aKey<bKey?aKey+'~'+bKey:bKey+'~'+aKey;
      if(n.lengthSq()<.5||aKey===bKey)continue;
      if(!edgeMap.has(id))edgeMap.set(id,[]);
      edgeMap.get(id).push({t,n,opposite:pts[k],a:pts[a],b:pts[b],start:aKey,end:bKey});
    }
  }
  const segments=[];
  // Connected surface components keep a nearby, unrelated shell from
  // receiving wear just because its 3D bounding box is close to an edge.
  const parent=new Int32Array(triCount);
  for(let t=0;t<triCount;t++)parent[t]=t;
  function root(t){while(parent[t]!==t){parent[t]=parent[parent[t]];t=parent[t];}return t;}
  for(const shared of edgeMap.values()){
    if(shared.length!==2)continue; // open boundaries and non-manifold welds excluded
    const [a,b]=shared;
    if(a.t===b.t||a.start!==b.end||a.end!==b.start)continue;
    parent[root(a.t)]=root(b.t);
    const signed=classifyEdge(a.n,b.opposite,a.a,b.n);
    if(Math.abs(signed)<.5)continue;
    const box=new THREE.Box3().setFromPoints([a.a,a.b]);
    segments.push({a:a.a,b:a.b,angle:signed,box,triangles:[a.t,b.t],meshId:mesh?mesh.getX(a.t*3):0});
  }
  // Search a bounded nearest-neighbor tree, rather than sorting every
  // feature in a coarse grid cell (quadratic on highly tessellated meshes).
  edgeMap.clear();keys.length=0;
  for(const segment of segments)segment.component=root(segment.triangles[0]);
  const segmentBounds=new Float32Array(segments.length*6);
  const own=new Map();
  for(let i=0;i<segments.length;i++){
    const s=segments[i],b=s.box;
    segmentBounds.set([b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z],i*6);
    for(const t of s.triangles){if(!own.has(t))own.set(t,[]);own.get(t).push(i);}
  }
  const tree=buildBoundsTree(segmentBounds,segments.length,8);
  const counts=new Uint8Array(triCount);
  const selected=segments.length?new Uint32Array(triCount*candidates):new Uint32Array(0);
  let groupCount=0,overflow=0,maxFound=0;
  const stack=new Int32Array(64),distances=new Float64Array(candidates),ids=new Uint32Array(candidates);
  function gap(t,b,o){
    let d=0;
    for(let a=0;a<3;a++){const v=Math.max(0,triBounds[t*6+a]-b[o+a+3],b[o+a]-triBounds[t*6+a+3]);d+=v*v;}
    return d;
  }
  const radius=(maxDistance+1e-4)**2;
  for(let t=0;segments.length&&t<triCount;t++){
    const ownIDs=own.get(t)||[],meshId=mesh?mesh.getX(t*3):0,component=root(t);
    let count=0,top=0,truncated=false;
    for(const id of ownIDs){if(count>=candidates)break;ids[count]=id;distances[count++]=-1;}
    stack[top++]=0;
    const worseThan=(d,id,j)=>d>distances[j]||(d===distances[j]&&id>ids[j]);
    while(top){
      const n=stack[--top],o=n*8,d=gap(t,tree.nodes,o);
      const cutoff=count===candidates?Math.min(radius,distances[count-1]):radius;
      if(d>cutoff){if(d<=radius)truncated=true;continue;}
      const l=tree.nodes[o+6],r=tree.nodes[o+7];
      if(l>=0){
        const dl=gap(t,tree.nodes,l*8),dr=gap(t,tree.nodes,r*8);
        if(dl<dr){stack[top++]=r;stack[top++]=l;}else{stack[top++]=l;stack[top++]=r;}
        continue;
      }
      for(let j=-l-1;j<-l-1+r;j++){
        const id=tree.order[j];
        if(segments[id].meshId!==meshId||segments[id].component!==component||ownIDs.includes(id))continue;
        const distance=gap(t,segmentBounds,id*6);
        if(distance>radius)continue;
        if(count===candidates){truncated=true;if(worseThan(distance,id,count-1))continue;}
        let at=Math.min(count,candidates-1);
        while(at>0&&!worseThan(distance,id,at-1)){ids[at]=ids[at-1];distances[at]=distances[at-1];at--;}
        ids[at]=id;distances[at]=distance;count=Math.min(candidates,count+1);
      }
    }
    if(truncated)overflow++;
    maxFound=Math.max(maxFound,count+(truncated?1:0));
    counts[t]=count;groupCount+=Math.ceil(count/4);
    for(let j=0;j<count;j++)selected[t*candidates+j]=ids[j];
  }
  const segmentStart=triCount+groupCount;
  const atlas=floatAtlas(segmentStart+segments.length*2,maxTextureSize);
  const packed=atlas.texture.image.data;
  let cursor=triCount;
  for(let t=0;t<triCount;t++){
    const count=counts[t];writeHeader(packed,t,count,cursor);
    for(let j=0;j<count;j++)packed[cursor*4+j]=selected[t*candidates+j];
    cursor+=Math.ceil(count/4);
  }
  for(let i=0;i<segments.length;i++){
    const segment=segments[i],base=(segmentStart+i*2)*4;
    packed.set([segment.a.x,segment.a.y,segment.a.z,segment.angle],base);
    packed.set([segment.b.x,segment.b.y,segment.b.z,0],base+4);
  }
  return {...atlas,segmentStart,segments,overflow,maxFound};
}
export function segmentDistance3D(point,a,b){
  const e=b.clone().sub(a);
  const t=THREE.MathUtils.clamp(point.clone().sub(a).dot(e)/Math.max(1e-12,e.lengthSq()),0,1);
  return point.distanceTo(a.clone().addScaledVector(e,t));
}
export function nearestFeatureDistance(point,segments,minAngle=0,sign=1){
  let distance=Infinity;
  for(const segment of segments){
    if(segment.angle*sign<minAngle)continue;
    distance=Math.min(distance,segmentDistance3D(point,segment.a,segment.b));
  }
  return distance;
}
