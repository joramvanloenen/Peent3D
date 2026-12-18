precision highp float;
in vec2 vUv;
uniform sampler2D uPosition;
uniform sampler2D uEdges;
uniform int uMode;
out vec4 frag;
void main(){
 vec4 pos=texture(uPosition,vUv);
 if(pos.a<.5){frag=vec4(0.);return;}
 vec4 e=texture(uEdges,vUv);
 // Narrow physical distance band (mesh coordinates), independent of UV size.
 float convex=(e.b/180.)*(1.-smoothstep(0.,.055,e.r));
 float concave=(e.a/180.)*(1.-smoothstep(0.,.055,e.g));
 if(uMode==0)frag=vec4(convex,concave,0.,1.);
 else {
   float cavity=clamp(e.a/90.,0.,1.)*(1.-smoothstep(0.,.055,e.g));
   frag=vec4(vec3(cavity),1.);
 }
}
