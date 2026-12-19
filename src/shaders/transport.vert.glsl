precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uLinks,uClimate,uDeposits,uMask,uPaint,uPosition,uNormal;
uniform int uKind;
uniform float uWash,uDose,uRadius;
uniform vec3 uStart,uEnd,uFace;
out vec4 flux;
float influence(ivec2 q){
 vec2 uv=(vec2(q)+.5)/vec2(textureSize(uLinks,0));
 float mask=textureLod(uMask,uv,0.).r*textureLod(uPaint,uv,0.).r;
 if(uKind!=6)return mask;
 vec3 axis=uEnd-uStart,p=texelFetch(uPosition,q,0).xyz;
 float t=clamp(dot(p-uStart,axis)/max(1.e-9,dot(axis,axis)),0.,1.);
 vec3 d=(p-uStart-t*axis)/uRadius;
 vec3 n=normalize(texelFetch(uNormal,q,0).xyz*2.-1.);
 if(abs(dot(d,uFace))>.38)return 0.;
 return mask*(1.-smoothstep(.24,1.,length(d)))*smoothstep(.1,.65,dot(n,uFace))*min(1.,1.6*uRadius/max(.0001,length(axis)));
}
// Two point sprites per source debit and credit the same parcel. Additive
// blending handles converging streams without CPU readback or float atomics.
void main(){
 gl_PointSize=1.;gl_Position=vec4(2.,2.,0.,1.);flux=vec4(0.);
 int size=textureSize(uLinks,0).x,id=gl_VertexID/2;
 ivec2 src=ivec2(id%size,id/size);
 vec4 link=texelFetch(uLinks,src,0);
 if(link.z<=0.)return;
 vec4 c=texelFetch(uClimate,src,0);
 if(c.r<.0001)return;
 ivec2 dst=ivec2(link.xy);
 bool credit=gl_VertexID%2==1;
 bool drain=dst.x<0;
 if(drain&&credit)return;
 float dt=uDose*influence(src);
 if(!drain)dt=min(dt,uDose*influence(dst));
 if(dt<=0.)return;
 float q=1.-exp(-dt*link.z*(.32+.54*c.r));
 float shear=uWash*q*c.r;
 float mud=texelFetch(uDeposits,src,0).r;
 // Green carries discoloration potential. Wet oxide supplies pigment without
 // losing metal scale. Rewetting a stain carries a diluted tint downstream.
 float tint=max(c.g*.62,c.a*.91)*smoothstep(0.,.32,shear);
 vec4 load=vec4(c.r*q,credit?tint:0.,c.b*min(.9,shear*1.35),mud*min(.7,shear*.78));
 ivec2 outPixel=credit?dst:src;
 float weight=credit?link.w/max(.1,texelFetch(uLinks,dst,0).w):-1.;
 flux=load*weight;
 gl_Position=vec4((vec2(outPixel)+.5)*2./float(size)-1.,0.,1.);
}
