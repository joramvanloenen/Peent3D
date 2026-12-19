import {Vector3 as V,Box3,Ray,Triangle,Quaternion} from 'three';
import {buildBoundsTree} from './spatial-tree.js';

// Continuous separating-axis test for a translating convex piece against a
// triangle. Intersect the time intervals of overlap on all face normals and
// edge cross products. No timestep tunnelling through thin panels.
export function sweep(piece,origin,direction,tri,limit){
 const normal=tri.getNormal(new V());
 if(normal.lengthSq()<.5)return null;
 const edges=[tri.b.clone().sub(tri.a),tri.c.clone().sub(tri.b),tri.a.clone().sub(tri.c)];
 const axes=[normal,...piece.normals];
 for(const a of piece.edges)for(const b of edges)axes.push(new V().crossVectors(a,b));
 let enter=0,exit=limit;
 for(const axis of axes){
  if(axis.lengthSq()<1e-18)continue;
  const speed=direction.dot(axis);
  let min=Infinity,max=-Infinity;
  for(const p of piece.vertices){const v=p.dot(axis);min=Math.min(v,min);max=Math.max(v,max);}
  const a=tri.a.dot(axis),b=tri.b.dot(axis),c=tri.c.dot(axis);
  const lo=Math.min(a,b,c)-origin.dot(axis)-max,hi=Math.max(a,b,c)-origin.dot(axis)-min;
  if(Math.abs(speed)<1e-12){if(lo>0||hi<0)return null;continue;}
  enter=Math.max(enter,(speed>0?lo:hi)/speed);
  exit=Math.min(exit,(speed>0?hi:lo)/speed);
  if(enter>exit+1e-8)return null;
 }
 if(enter>=limit)return null;
 const center=origin.clone().addScaledVector(direction,enter);
 const point=tri.closestPointToPoint(center,new V());
 // Refine from the center to the leading corner on face impacts.
 let best=center.distanceToSquared(point);
 for(const offset of piece.vertices){
  const v=center.clone().add(offset),q=tri.closestPointToPoint(v,new V());
  const d=q.distanceToSquared(v);
  if(d<best){point.copy(q);best=d;}
 }
 return {distance:enter,point,normal};
}

function fragment(type,r,random){
 const q=new Quaternion().setFromAxisAngle(new V(random()-.5,random()-.5,random()-.5).normalize(),random()*6.283185);
 const shard=type===2;
 const vertices=shard?[new V(1,0,0),new V(-.5,.4,0),new V(-.5,-.4,.22),new V(-.5,-.4,-.22)]:[];
 if(!shard)for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])
  vertices.push(new V(x,y*(type===1?.26:.85),z*(type===1?.09:.74)));
 for(const p of vertices)p.multiplyScalar(r).applyQuaternion(q);
 const edges=[],normals=[];
 if(shard){
  for(let i=0;i<4;i++){
   for(let j=0;j<i;j++)edges.push(vertices[i].clone().sub(vertices[j]));
   normals.push(new Triangle(vertices[i],vertices[(i+1)%4],vertices[(i+2)%4]).getNormal(new V()));
  }
 }else{
  for(const p of [new V(1,0,0),new V(0,1,0),new V(0,0,1)])edges.push(p.applyQuaternion(q));
  normals.push(...edges);
 }
 return {vertices,edges,normals};
}

export function bombard(geometry,{seed,count,radius,speed,shape=0}){
 let state=(seed+1)*7919;
 const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
 const pos=geometry.getAttribute('position'),n=pos.count/3;
 const bounds=new Float32Array(6*n),areas=new Float64Array(n);
 const tri=new Triangle(),box=new Box3();
 const read=i=>tri.setFromAttributeAndIndices(pos,3*i,3*i+1,3*i+2);
 let total=0;
 for(let i=0;i<n;i++){
  read(i);box.makeEmpty().expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
  box.min.toArray(bounds,i*6);box.max.toArray(bounds,i*6+3);
  areas[i]=total+=tri.getArea();
 }
 if(!total)throw Error('No surface for metal impacts');
 const {nodes,order}=buildBoundsTree(bounds,n);
 const span=new V().fromArray(nodes,3).distanceTo(new V().fromArray(nodes));
 const hits=[];
 for(let attempt=0;attempt<count*5&&hits.length<count;attempt++){
  const target=random()*total;
  let lo=0,hi=n-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(areas[mid]<=target)lo=mid+1;else hi=mid;}
  read(lo);
  const u=Math.sqrt(random()),v=random();
  const aim=tri.a.clone().multiplyScalar(1-u).addScaledVector(tri.b,u*(1-v)).addScaledVector(tri.c,u*v);
  const y=random()*2-1,az=random()*Math.PI*2,h=Math.sqrt(1-y*y);
  const dir=new V(h*Math.cos(az),y,h*Math.sin(az));
  if(dir.dot(tri.getNormal(new V()))>0)dir.negate();
  const type=shape?shape-1:Math.floor(3*random()),r=radius*(.29+.48*random());
  const piece=fragment(type,r,random);
  const ray=new Ray(aim.addScaledVector(dir,-span-3*r),dir);
  const stack=[0];let first=null;
  while(stack.length){
   const k=stack.pop()*8;
   box.min.fromArray(nodes,k);box.max.fromArray(nodes,k+3);box.expandByScalar(1.6*r);
   if(!ray.intersectsBox(box))continue;
   const left=nodes[k+6],right=nodes[k+7];
   if(left>=0){stack.push(left,right);continue;}
   for(let j=0;j<right;j++){
    const contact=sweep(piece,ray.origin,dir,read(order[-left-1+j]),first?.distance??Infinity);
    if(contact)first=contact;
   }
  }
  if(!first)continue;
  const {point,normal}=first;
  const incidence=-normal.dot(dir);
  if(incidence<=.001)continue;
  const tangent=dir.clone().addScaledVector(normal,incidence);
  const velocity=speed*(.7+.55*random());
  const vn=velocity*incidence;
  // Coulomb friction and restitution partition incoming normal and sliding energy.
  const slip=Math.max(0,velocity*tangent.length()-.28*1.22*vn);
  const mass=[1.6,.64,.45][type]*Math.pow(r/radius,3);
  const energy=mass*vn*vn*(1-.22*.22);
  const width=r*[.87,.29,.2][type];
  hits.push({point:point.toArray(),normal:normal.toArray(),axis:tangent.normalize().toArray(),
   width,depth:Math.min(2.6,Math.sqrt(energy)*r/width),
   shear:Math.min(2,slip*Math.sqrt(mass)*r/width),length:Math.min(5*r,slip*slip*r*.82),type});
 }
 if(!hits.length)throw Error('No exposed faces hit. Check the mesh normals.');
 return hits;
}
