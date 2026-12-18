import {makeCompactModel} from './compact-geometry.js';

// Two-pass, typed-array Wavefront reader. It intentionally ignores MTL/image
// data and vertex colors (the painter imports geometry only). No line arrays,
// per-face strings, Vector3 allocations or expanded triangle object graph.
const whitespace=c=>c<=32;
function lineStart(text,i,end){
  while(i<end&&whitespace(text.charCodeAt(i)))i++;
  return i;
}
function tokenEnd(text,i,end){
  while(i<end){const c=text.charCodeAt(i);if(whitespace(c)||c===35)break;i++;}
  return i;
}
function lineEnd(text,i){
  const end=text.indexOf('\n',i);return end<0?text.length:end;
}
function vertexType(text,i,end){
  if(text.charCodeAt(i)!==118)return 0; // v / vt / vn
  if(i+1===end||whitespace(text.charCodeAt(i+1)))return 1;
  const next=text.charCodeAt(i+1);
  if(i+2===end||whitespace(text.charCodeAt(i+2)))return next===116?2:next===110?3:0;
  return 0;
}
function isFace(text,i,end){return text.charCodeAt(i)===102&&i+1<end&&whitespace(text.charCodeAt(i+1));}
function scanNumbers(text,i,end,array,offset,count){
  for(let k=0;k<count;k++){
    i=lineStart(text,i,end);const e=tokenEnd(text,i,end);
    if(e===i)throw Error('Incomplete OBJ vertex');
    const value=Number(text.slice(i,e));
    if(!Number.isFinite(value))throw Error('Invalid OBJ vertex coordinate');
    array[offset+k]=value;i=e;
  }
}
function objIndex(text,start,end,seen,total,optional){
  if(start===end){if(optional)return -1;throw Error('Missing OBJ face vertex index');}
  let sign=1,i=start,num=0;
  if(text.charCodeAt(i)===45){sign=-1;i++;}
  else if(text.charCodeAt(i)===43)i++;
  if(i===end)throw Error('Invalid OBJ index');
  for(;i<end;i++){
    const c=text.charCodeAt(i)-48;
    if(c<0||c>9)throw Error('Invalid OBJ face index');
    num=num*10+c;
  }
  if(!num)throw Error('OBJ face index cannot be zero');
  const index=sign<0?seen-num:num-1;
  if(index<0||index>=total)throw Error('OBJ face index is out of range');
  return index;
}
function parseCorner(text,i,end,out,seen,total){
  let a=i;while(a<end&&text.charCodeAt(a)!==47)a++;
  out[0]=objIndex(text,i,a,seen[0],total[0],false);
  if(a===end){out[1]=-1;out[2]=-1;return;}
  let b=a+1;while(b<end&&text.charCodeAt(b)!==47)b++;
  out[1]=objIndex(text,a+1,b,seen[1],total[1],true);
  out[2]=b===end?-1:objIndex(text,b+1,end,seen[2],total[2],true);
}
export function parseCompactOBJ(input,name,onProgress=()=>{}){
  // OBJ supports continued lines; only allocate a replacement string when used.
  const text=input.includes('\\\n')||input.includes('\\\r\n')?input.replace(/\\\r?\n/g,' '):input;
  const total=[0,0,0];let triangles=0;
  // Pass 1: count raw source streams and output triangles. Quads/ngons use the
  // same fan triangulation order as Three's previous OBJ importer.
  for(let line=0;line<text.length;){
    const end=lineEnd(text,line),i=lineStart(text,line,end);line=end+1;
    const type=vertexType(text,i,end);
    if(type)total[type-1]++;
    else if(isFace(text,i,end)){
      let start=i+1,corners=0;
      while((start=lineStart(text,start,end))<end&&text.charCodeAt(start)!==35){
        start=tokenEnd(text,start,end);corners++;
      }
      if(corners>=3)triangles+=corners-2;
    }
  }
  if(!triangles||!total[0])throw Error('The file does not contain any triangle meshes.');
  // Pass 2a: parse source vertices. This retains independent OBJ indices and
  // supports positive forward references without materializing face objects.
  const rawPos=new Float32Array(total[0]*3),rawUV=new Float32Array(total[1]*2),
    rawNormal=new Float32Array(total[2]*3);
  const seen=[0,0,0];
  onProgress('Reading '+total[0].toLocaleString()+' vertices…');
  for(let line=0;line<text.length;){
    const end=lineEnd(text,line),i=lineStart(text,line,end);line=end+1;
    const type=vertexType(text,i,end);
    if(type===1)scanNumbers(text,i+1,end,rawPos,seen[0]++*3,3);
    else if(type===2)scanNumbers(text,i+2,end,rawUV,seen[1]++*2,2);
    else if(type===3)scanNumbers(text,i+2,end,rawNormal,seen[2]++*3,3);
  }
  // Normalize normals once per source entry, not once per triangle corner.
  for(let i=0;i<rawNormal.length;i+=3){
    const l=Math.hypot(rawNormal[i],rawNormal[i+1],rawNormal[i+2])||1;
    rawNormal[i]/=l;rawNormal[i+1]/=l;rawNormal[i+2]/=l;
  }
  seen.fill(0);
  onProgress('Indexing '+triangles.toLocaleString()+' triangles…');
  // Position-keyed linked lists of (UV, normal) tuples. Typical dense meshes
  // have just one entry per position: this avoids millions of string Map keys.
  const head=new Int32Array(total[0]);head.fill(-1);
  let capacity=Math.min(triangles*3,Math.max(3,total[0])),used=0;
  let positions=new Float32Array(capacity*3),uvs=total[1]?new Float32Array(capacity*2):null,
    normals=total[2]?new Float32Array(capacity*3):null;
  let next=new Int32Array(capacity),storedUV=uvs?new Int32Array(capacity):null,
    storedNormal=normals?new Int32Array(capacity):null;
  function grow(){
    capacity=Math.min(triangles*3,Math.max(capacity+1,Math.ceil(capacity*1.5)));
    const copy=(a,itemSize)=>{const dst=new a.constructor(capacity*itemSize);dst.set(a);return dst;};
    positions=copy(positions,3);next=copy(next,1);
    if(uvs){uvs=copy(uvs,2);storedUV=copy(storedUV,1);}
    if(normals){normals=copy(normals,3);storedNormal=copy(storedNormal,1);}
  }
  let fx=0,fy=0,fz=0;
  function intern(corner,flat){
    const p=corner[0],uv=corner[1],n=corner[2];
    if(!flat){
      for(let j=head[p];j!==-1;j=next[j]){
        if((!storedUV||storedUV[j]===uv)&&(!storedNormal||storedNormal[j]===n))return j;
      }
    }
    if(used===capacity)grow();
    const j=used++,src=p*3,dst=j*3;
    positions[dst]=rawPos[src];positions[dst+1]=rawPos[src+1];positions[dst+2]=rawPos[src+2];
    if(uvs){
      storedUV[j]=uv;
      if(uv>=0){uvs[j*2]=rawUV[uv*2];uvs[j*2+1]=rawUV[uv*2+1];}
    }
    if(normals){
      storedNormal[j]=n;
      if(flat){normals[dst]=fx;normals[dst+1]=fy;normals[dst+2]=fz;}
      else if(n>=0){normals[dst]=rawNormal[n*3];normals[dst+1]=rawNormal[n*3+1];normals[dst+2]=rawNormal[n*3+2];}
    }
    // A flat face with no explicit normal must not share a smooth vertex.
    if(!flat){next[j]=head[p];head[p]=j;}
    return j;
  }
  const indices=new Uint32Array(triangles*3),polygonIds=new Uint32Array(triangles),parts=[];
  const first=new Int32Array(3);let previous=new Int32Array(3),current=new Int32Array(3);
  let t=0,polygon=0,part=null,group=null,newObject=true,newMaterial=true;
  function addTriangle(a,b,c){
    if(newObject||!part){
      part={start:t,count:0,meshId:parts.length,hasUV:false,groups:[]};parts.push(part);
      newObject=false;newMaterial=true;group=null;
    }
    if(newMaterial||!group){
      group={start:t,count:0,materialId:part.meshId*16+part.groups.length};part.groups.push(group);newMaterial=false;
    }
    if(a[1]>=0||b[1]>=0||c[1]>=0)part.hasUV=true;
    const flat=!!normals&&(a[2]<0||b[2]<0||c[2]<0);
    if(flat){
      const p=a[0]*3,q=b[0]*3,r=c[0]*3;
      const ax=rawPos[q]-rawPos[p],ay=rawPos[q+1]-rawPos[p+1],az=rawPos[q+2]-rawPos[p+2];
      const bx=rawPos[r]-rawPos[p],by=rawPos[r+1]-rawPos[p+1],bz=rawPos[r+2]-rawPos[p+2];
      fx=ay*bz-az*by;fy=az*bx-ax*bz;fz=ax*by-ay*bx;const l=Math.hypot(fx,fy,fz)||1;
      fx/=l;fy/=l;fz/=l;
    }
    const o=t*3;indices[o]=intern(a,flat);indices[o+1]=intern(b,flat);indices[o+2]=intern(c,flat);
    polygonIds[t]=polygon;t++;part.count++;group.count++;
  }
  // Pass 2b: parse face tokens straight into the compact index buffer.
  // Relative negative indices are resolved against declarations seen so far.
  for(let line=0;line<text.length;){
    const end=lineEnd(text,line),i=lineStart(text,line,end);line=end+1;
    const type=vertexType(text,i,end);
    if(type){seen[type-1]++;continue;}
    if(isFace(text,i,end)){
      let start=i+1,corners=0;
      while((start=lineStart(text,start,end))<end&&text.charCodeAt(start)!==35){
        const e=tokenEnd(text,start,end);
        parseCorner(text,start,e,current,seen,total);
        if(corners===0)first.set(current);
        else if(corners>=2)addTriangle(first,previous,current);
        const tmp=previous;previous=current;current=tmp;
        corners++;start=e;
      }
      if(corners>=3)polygon++;
    }else{
      const c=text.charCodeAt(i),after=text.charCodeAt(i+1);
      if((c===111||c===103)&&(i+1===end||whitespace(after)))newObject=true;
      else if(c===117&&text.startsWith('usemtl',i)&&whitespace(text.charCodeAt(i+6)))newMaterial=true;
    }
  }
  if(t!==triangles)throw Error('OBJ triangle count changed while parsing');
  // Return exact-backed arrays. Transferring a subarray would transfer its
  // entire backing allocation, including unused capacity.
  const trim=(array,size)=>array&&(array.length===size?array:array.slice(0,size));
  onProgress('Normalizing indexed geometry…');
  return makeCompactModel({
    positions:trim(positions,used*3),uvs:trim(uvs,used*2),normals:trim(normals,used*3),
    indices:used<=65536?new Uint16Array(indices):indices,parts,name,polygonIds:polygon<triangles?polygonIds:null
  });
}
