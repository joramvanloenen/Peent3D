// Topology is derived from the same mesh-local welded positions as the
// geometric baker. A UV region is a connected surface with matching UVs at
// both endpoints of every shared edge, not a flood fill of the texture.
export const FILL_MODES=['triangle','polygon','mesh','uv'];
export function buildFillTopology(geometry,onProgress=()=>{}){
  const pos=geometry.getAttribute('position'),uv=geometry.getAttribute('uv'),mesh=geometry.getAttribute('aMeshId');
  const count=pos.count/3;
  if(geometry.index||!Number.isInteger(count)||!uv)throw Error('Fill topology requires expanded triangles and UVs');
  const makeSet=()=>Uint32Array.from({length:count},(_,i)=>i);
  const surface=makeSet(),island=makeSet();
  const root=(parents,i)=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
  const join=(parents,a,b)=>{a=root(parents,a);b=root(parents,b);if(a!==b)parents[Math.max(a,b)]=Math.min(a,b);};
  const vertices=new Map(),ids=new Uint32Array(pos.count);
  onProgress('Welding geometric vertices…',0);
  for(let i=0;i<pos.count;i++){
    const key=(mesh?.getX(i)??0)+'|'+Math.round(pos.getX(i)*1e5)+','+Math.round(pos.getY(i)*1e5)+','+Math.round(pos.getZ(i)*1e5);
    let id=vertices.get(key);
    if(id===undefined){id=vertices.size;vertices.set(key,id);}
    ids[i]=id;
    if(i%90000===0)onProgress('Welding geometric vertices…',.35*i/pos.count);
  }
  const stride=vertices.size;vertices.clear();
  const edges=new Map(),extraUVs=new Map();
  const next=c=>c%3===2?c-2:c+1;
  const uvEqual=(a,b)=>Math.abs(uv.getX(a)-uv.getX(b))<=1e-6&&Math.abs(uv.getY(a)-uv.getY(b))<=1e-6;
  function sameUVEdge(a,b){
    const an=next(a),bn=next(b);
    return ids[a]===ids[b]?uvEqual(a,b)&&uvEqual(an,bn):uvEqual(a,bn)&&uvEqual(an,b);
  }
  for(let c=0;c<pos.count;c++){
    const a=ids[c],b=ids[next(c)];
    if(a===b)continue;
    const edge=Math.min(a,b)*stride+Math.max(a,b),first=edges.get(edge),t=Math.floor(c/3);
    if(first===undefined){edges.set(edge,c);continue;}
    join(surface,t,Math.floor(first/3));
    if(sameUVEdge(c,first))join(island,t,Math.floor(first/3));
    else {
      // Non-manifold edges may have more than two chart-side UV pairs.
      const list=extraUVs.get(edge);
      const match=list?.find(other=>sameUVEdge(c,other));
      if(match!==undefined)join(island,t,Math.floor(match/3));
      else if(list)list.push(c);
      else extraUVs.set(edge,[c]);
    }
    if(c%90000===0)onProgress('Finding connected mesh and UV regions…',.35+.55*c/pos.count);
  }
  for(let i=0;i<count;i++){surface[i]=root(surface,i);island[i]=root(island,i);}
  onProgress('Fill regions ready',1);
  return {mesh:surface,uv:island};
}
