// Compact median-split bounding-volume tree, stored in typed arrays.
// Each node occupies 8 floats: bounds xyz/xyz and two child IDs (or a leaf
// range encoded as negative start-1 and count). No recursive array slicing.
export function buildBoundsTree(bounds,count,leafSize=4){
  const order=new Uint32Array(count);
  for(let i=0;i<count;i++)order[i]=i;
  const maxLeaves=2**Math.ceil(Math.log2(Math.max(1,count/leafSize)));
  const nodes=new Float32Array((2*maxLeaves-1)*8);
  let nodeCount=0;
  const center=(id,axis)=>bounds[id*6+axis]+bounds[id*6+axis+3];
  function select(lo,hi,k,axis){
    while(lo<hi){
      const pivot=center(order[(lo+hi)>>1],axis);
      let i=lo,j=hi;
      while(i<=j){
        while(center(order[i],axis)<pivot)i++;
        while(center(order[j],axis)>pivot)j--;
        if(i<=j){const t=order[i];order[i++]=order[j];order[j--]=t;}
      }
      if(k<=j)hi=j;else if(k>=i)lo=i;else return;
    }
  }
  function visit(start,end){
    const id=nodeCount++,o=id*8;
    for(let a=0;a<3;a++){
      let lo=Infinity,hi=-Infinity;
      for(let j=start;j<end;j++){
        const i=order[j]*6;
        lo=Math.min(lo,bounds[i+a]);hi=Math.max(hi,bounds[i+a+3]);
      }
      nodes[o+a]=lo;nodes[o+a+3]=hi;
    }
    if(end-start<=leafSize){
      nodes[o+6]=-start-1;nodes[o+7]=end-start;
    }else{
      const dx=nodes[o+3]-nodes[o],dy=nodes[o+4]-nodes[o+1],dz=nodes[o+5]-nodes[o+2];
      const axis=dx>dy?(dx>dz?0:2):(dy>dz?1:2),mid=(start+end)>>1;
      select(start,end-1,mid,axis);
      nodes[o+6]=visit(start,mid);nodes[o+7]=visit(mid,end);
    }
    return id;
  }
  if(count)visit(0,count);
  return {nodes,order,nodeCount};
}
