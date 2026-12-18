precision highp float;
in vec2 vUv;
uniform sampler2D uPrevious;
uniform sampler2D uEffect;
uniform int uMode;
uniform float uOpacity;
uniform float uLevelMin;
uniform float uLevelMax;
out vec4 frag;
void main(){
 float base=texture(uPrevious,vUv).r;
 float mask=texture(uEffect,vUv).r;
 float a=clamp(uOpacity,0.,1.);
 float value=mask;
 if(uMode==0)value=mix(base,mask,a);
 else if(uMode==1)value=base*mix(1.,mask,a);
 else if(uMode==2)value=min(1.,base+mask*a);
 else if(uMode==3)value=base*(1.-mask*a);
 else if(uMode==4)value=max(base,mask*a);
 else if(uMode==5)value=min(base,mix(1.,mask,a));
 else if(uMode==6)value=mask*a; // first effect uses actual opacity
 else if(uMode==7)value=mix(base,1.-(1.-base)*(1.-mask),a); // Screen
 else if(uMode==8)value=mix(base,base<.5?2.*base*mask:1.-2.*(1.-base)*(1.-mask),a); // Overlay
 else if(uMode==9)value=mix(base,abs(base-mask),a); // Difference
 else if(uMode==10)value=mix(base,min(base,mask),a); // Darken
 else if(uMode==11)value=mix(base,max(base,mask),a);
 else if(uMode==12){
   float lo=clamp(min(uLevelMin,uLevelMax),0.,1.),hi=clamp(max(uLevelMin,uLevelMax),0.,1.);
   float remapped=hi-lo<.00001?step(hi,base):clamp((base-lo)/(hi-lo),0.,1.);
   value=mix(base,remapped,a);
 }
 frag=vec4(vec3(clamp(value,0.,1.)),1.);
}
