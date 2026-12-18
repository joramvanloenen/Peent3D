precision highp float;
precision highp int;
precision highp sampler2D;
in vec3 vPosition;
in vec3 vNormal;
in float vCurvature;
in vec3 vSignedMeanCurvature;
flat in vec3 vGeometricNormal;
flat in int vId;
flat in int vTriangleId;
uniform int uMode;
uniform vec3 uMin;
uniform vec3 uSize;
out vec4 frag;
vec3 idColor(int id){
 return vec3(fract(float(id)*.61803398875+.20),
             fract(float(id)*.38196601125+.42),
             fract(float(id)*.75487766625+.63));
}
void main(){
 vec3 norm=normalize(vNormal);
 if(uMode==0) frag=vec4(vPosition,1.);
 else if(uMode==1) frag=vec4(norm*.5+.5,1.);
 else if(uMode==2) frag=vec4(vec3(vCurvature),1.);
 else if(uMode==3) frag=vec4(idColor(vId),1.);
 else if(uMode==4) frag=vec4(vec3(clamp((vPosition.y-uMin.y)/max(.0001,uSize.y),0.,1.)),1.);
 else if(uMode==5) frag=vec4(.5,.5,1.,1.);
 else if(uMode==6) frag=vec4(1.);
 else if(uMode==7) frag=vec4(vSignedMeanCurvature,1.);
 else if(uMode==8){
   // Half float render targets can exactly represent each 0..255 chunk.
   // This preserves triangle IDs beyond float16's integer precision limit.
   int i=vTriangleId;
   frag=vec4(float(i%256),float((i/256)%256),float(i/65536),1.);
 }
 else if(uMode==9)frag=vec4(normalize(vGeometricNormal)*.5+.5,1.);
}
