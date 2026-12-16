import * as THREE from 'three';

// Static 2D triangle grid for O(1)-average brush picking on the UV viewport.
// Built once per imported mesh. Coordinates are authored UVs, not bake-expanded
// triangle coverage; paint destinations remain geometrically exact.
export function buildUVPicker(geometry,{resolution=64}={}){
 const uv=geometry.getAttribute('uv'),pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
 if(!uv||!pos)throw Error('UV picking requires UV and position attributes.');
 const triangles=Math.floor(uv.count/3),cells=new Array(resolution*resolution).fill(null).map(()=>[]);
 const cellsFor=(v)=>Math.max(0,Math.min(resolution-1,Math.floor(v*resolution)));
 for(let t=0;t<triangles;t++){
   const i=t*3,a=[uv.getX(i),uv.getY(i)],b=[uv.getX(i+1),uv.getY(i+1)],c=[uv.getX(i+2),uv.getY(i+2)];
   const minX=cellsFor(Math.min(a[0],b[0],c[0])),maxX=cellsFor(Math.max(a[0],b[0],c[0]));
   const minY=cellsFor(Math.min(a[1],b[1],c[1])),maxY=cellsFor(Math.max(a[1],b[1],c[1]));
   // Even a very large UV triangle must remain paintable. Previously the
   // grid skipped triangles covering >80% of the atlas, leaving entire mesh
   // faces impossible to paint in UV view.
   for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++)cells[y*resolution+x].push(t);
 }
 const point=new THREE.Vector3(),n=new THREE.Vector3();
 return {
  cells,resolution,
  pick(u,v){
    if(u<0||u>1||v<0||v>1)return null;
    const tests=cells[cellsFor(v)*resolution+cellsFor(u)];
    for(const t of tests){
      const i=t*3;
      const ax=uv.getX(i),ay=uv.getY(i),bx=uv.getX(i+1),by=uv.getY(i+1),cx=uv.getX(i+2),cy=uv.getY(i+2);
      const den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(Math.abs(den)<1e-14)continue;
      const w0=((by-cy)*(u-cx)+(cx-bx)*(v-cy))/den;
      const w1=((cy-ay)*(u-cx)+(ax-cx)*(v-cy))/den;
      const w2=1-w0-w1;
      if(w0<-.00001||w1<-.00001||w2<-.00001)continue;
      point.set(0,0,0);n.set(0,0,0);
      for(const [k,w] of [[0,w0],[1,w1],[2,w2]]){
        point.x+=pos.getX(i+k)*w;point.y+=pos.getY(i+k)*w;point.z+=pos.getZ(i+k)*w;
        if(normal){n.x+=normal.getX(i+k)*w;n.y+=normal.getY(i+k)*w;n.z+=normal.getZ(i+k)*w;}
      }
      if(n.lengthSq()<.00001){
        n.set(pos.getX(i+1)-pos.getX(i),pos.getY(i+1)-pos.getY(i),pos.getZ(i+1)-pos.getZ(i))
          .cross(new THREE.Vector3(pos.getX(i+2)-pos.getX(i),pos.getY(i+2)-pos.getY(i),pos.getZ(i+2)-pos.getZ(i)));
      }
      return {point:point.clone(),normal:n.normalize().clone(),uv:new THREE.Vector2(u,v),triangle:t};
    }
    return null;
  }
 };
}
