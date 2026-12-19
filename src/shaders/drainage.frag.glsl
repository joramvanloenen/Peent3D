precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uPosition,uNormal,uTriangle,uSeams,uEdges;
uniform int uWidth;
out vec4 frag;
vec4 recordAt(int i){return texelFetch(uSeams,ivec2(i%uWidth,i/uWidth),0);}
int triangle(ivec2 xy){
 return int(dot(round(texelFetch(uTriangle,xy,0).rgb),vec3(1.,256.,65536.)));
}
// One directed link per surface sample. Choose the steepest descent in model
// space. Coordinates up to 2047 are exact in the half-float cache.
void main(){
 ivec2 xy=ivec2(gl_FragCoord.xy),size=textureSize(uPosition,0);
 vec4 p=texelFetch(uPosition,xy,0);
 if(p.a<.5){frag=vec4(0.);return;}
 vec3 n=normalize(texelFetch(uNormal,xy,0).xyz*2.-1.);
 float slope=0.,dx=1.,dy=1.;
 ivec2 dest=xy;
 for(int i=0;i<8;i++){
  ivec2 dir=ivec2((i+int(i>=4))%3-1,(i+int(i>=4))/3-1);
  ivec2 q=xy+dir;
  if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,size)))continue;
  vec4 v=texelFetch(uPosition,q,0);
  vec3 d=v.xyz-p.xyz;
  float l=length(d);
  if(v.a<.5||l<1.e-6||l>24./float(size.x)||abs(dot(d,n))>.65*l)continue;
  if(dir.x==0)dy=min(dy,l);
  if(dir.y==0)dx=min(dx,l);
  float s=-d.y/l;
  if(s>slope+.0001){slope=s;dest=q;}
 }
 // Map split UVs through the welded edge, verifying the destination triangle.
 vec4 h=recordAt(triangle(xy));
 int start=int(h.g+.5)+65536*int(h.b+.5);
 for(int j=0;j<3;j++){
  if(j>=int(h.x+.5))break;
  int k=start+4*j;
  vec4 a=recordAt(k),b=recordAt(k+1);
  vec3 edge=b.xyz-a.xyz;
  float t=clamp(dot(p.xyz-a.xyz,edge)/max(dot(edge,edge),1.e-10),0.,1.);
  float r=distance(p.xyz,a.xyz+t*edge);
  if(r>1.45*abs(a.w)/float(size.x))continue;
  vec4 side=recordAt(k+2),inside=recordAt(k+3);
  vec2 uv=mix(side.xy,side.zw,t)+inside.xy*min(inside.z*.35,1.3/float(size.x));
  ivec2 q=ivec2(uv*vec2(size));
  if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,size))||triangle(q)!=int(round(inside.w)))continue;
  vec4 v=texelFetch(uPosition,q,0);
  float s=(p.y-v.y)/max(distance(p.xyz,v.xyz),1.e-6);
  if(v.a>.5&&s>slope){slope=s;dest=q;}
 }
 vec4 edges=texelFetch(uEdges,xy,0);
 float pocket=(1.-smoothstep(.0,.1,edges.g))*smoothstep(6.,80.,edges.a);
 // Free outflow at steep open boundaries. A concave stop traps sediment.
 if(slope<.01&&abs(n.y)<.8&&pocket<.15){dest=ivec2(-1);slope=.8;}
 if(dx==1.)dx=dy;
 if(dy==1.)dy=dx;
 float area=clamp(dx*dy*float(size.x*size.y),.1,576.);
 frag=vec4(vec2(dest),slope*(1.-.94*pocket),area);
}
