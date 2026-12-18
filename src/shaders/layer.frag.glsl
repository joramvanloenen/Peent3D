precision highp float;
in vec2 vUv;
uniform sampler2D uPrevious,uDamage,uClimate;
uniform int uWeather;
uniform sampler2D uPosition;
uniform sampler2D uNormal;
uniform sampler2D uSmartMask;
uniform sampler2D uPaint;
uniform sampler2D uImage;
uniform sampler2D uTangent;
uniform int uComponent;
uniform int uTexturesOnly;
uniform float uNormalStrength;
uniform int uNormalFlip;
uniform int uHasImage;
uniform int uMode;
uniform int uHasPrevious;
uniform int uProjection;
uniform int uBlendMode;
uniform vec3 uColor;
uniform float uRoughness;
uniform float uMetallic;
uniform float uHeight;
uniform float uOpacity;
uniform float uScale;
uniform float uSeed;
uniform float uStrength;
out vec4 frag;
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise2(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y);
}
float fbm(vec2 p){float s=0.,a=.5;for(int k=0;k<4;k++){s+=a*noise2(p);p=p*2.03+vec2(11.,5.);a*=.5;}return s/.9375;}
vec3 weights(vec3 n){vec3 w=pow(abs(n),vec3(4.));return w/max(w.x+w.y+w.z,1.e-5);}
vec4 triplanarImage(vec3 p,vec3 n) {
 vec3 w=weights(n);
 return texture(uImage,p.zy)*w.x+texture(uImage,p.xz)*w.y+texture(uImage,p.xy)*w.z;
}
float scalar(vec4 sampleValue){
 if(uComponent==1)return sampleValue.g;
 if(uComponent==2)return sampleValue.b;
 if(uComponent==3)return sampleValue.a;
 if(uComponent==4)return dot(sampleValue.rgb,vec3(.2126,.7152,.0722));
 if(uComponent==5)return 1.-sampleValue.r;
 return sampleValue.r;
}
vec3 unpackNormal(vec3 c){
 vec3 v=c*2.-1.;if(uNormalFlip==1)v.y=-v.y;
 return normalize(vec3(v.xy*uNormalStrength,max(v.z,.01)));
}
vec3 triplanarNormal(vec3 p,vec3 n){
 // Each planar sample's U/V axes agree with the color/scalar projection.
 // Blend perturbations in mesh space, not RGB tangent-space vectors.
 vec3 w=weights(n);
 vec3 a=unpackNormal(texture(uImage,p.zy).rgb);
 vec3 b=unpackNormal(texture(uImage,p.xz).rgb);
 vec3 c=unpackNormal(texture(uImage,p.xy).rgb);
 vec3 slope=vec3(0.,a.y,a.x)/max(.05,a.z)*w.x+
            vec3(b.x,0.,b.y)/max(.05,b.z)*w.y+
            vec3(c.x,c.y,0.)/max(.05,c.z)*w.z;
 vec3 detail=normalize(n+slope-n*dot(n,slope));
 vec3 raw=texture(uTangent,vUv).xyz;
 float len=length(raw);
 if(len<.1)return vec3(0,0,1);
 vec3 t=normalize(raw-n*dot(raw,n));
 vec3 bitangent=normalize(cross(n,t))*(len<.75?-1.:1.);
 return normalize(vec3(dot(detail,t),dot(detail,bitangent),max(.01,dot(detail,n))));
}
float triplanarNoise(vec3 p,vec3 n){
 vec3 w=pow(abs(n),vec3(4.));w/=max(w.x+w.y+w.z,1.e-5);
 return w.x*fbm(p.zy)+w.y*fbm(p.xz)+w.z*fbm(p.xy);
}
vec3 blendLayer(vec3 base,vec3 layer,int mode){
 if(mode==1)return base*layer;                            // Multiply
 if(mode==2)return 1.-(1.-base)*(1.-layer);               // Screen
 if(mode==3)return mix(2.*base*layer,1.-2.*(1.-base)*(1.-layer),step(.5,base)); // Overlay
 if(mode==4)return clamp(base+layer,0.,1.);              // Add
 if(mode==5)return clamp(base-layer,0.,1.);              // Subtract
 if(mode==6)return min(base,layer);                       // Darken
 if(mode==7)return max(base,layer);                       // Lighten
 return layer;                                            // Normal
}
void main(){
 vec4 pos=texture(uPosition,vUv);
 if(pos.a<.5){frag=vec4(0.);return;}
 vec3 n=normalize(texture(uNormal,vUv).rgb*2.-1.);
 float mask=texture(uSmartMask,vUv).r*texture(uPaint,vUv).r*uOpacity;
 vec3 initial=uMode==0?vec3(.65):uMode==1?vec3(.65):uMode==3?vec3(.5):uMode==4?vec3(.5,.5,1.):uMode==5?vec3(1.):vec3(0.);
 vec4 previous=uHasPrevious==1?texture(uPrevious,vUv):vec4(initial,1.);
 vec4 damage=vec4(0.),climate=vec4(0.);
 if(uWeather>=0){
  damage=texture(uDamage,vUv);climate=texture(uClimate,vUv);
  if(uWeather==0)mask*=1.-max(damage.a,smoothstep(.18,.85,damage.g));
 }
 if(uHasImage==0&&(uTexturesOnly==1||uMode>=4)){frag=vec4(previous.rgb,1.);return;}
 if(uMode==4){
   vec3 detail=uProjection==1?triplanarNormal(pos.xyz*uScale,n):unpackNormal(texture(uImage,vUv*uScale).rgb);
   vec3 base=normalize(previous.rgb*2.-1.);
   frag=vec4(normalize(mix(base,detail,mask))*.5+.5,1.);return;
 }
 vec4 image=uHasImage==1?(uProjection==1?triplanarImage(pos.xyz*uScale,n):texture(uImage,vUv*uScale)):vec4(1.);
 float variation=0.;
 if(uStrength>0.0001&&(uMode==0||(uHasImage==0&&(uMode==1||uMode==3)))){
   float noiseValue=uProjection==1?triplanarNoise(pos.xyz*uScale*3.+uSeed,n):fbm(vUv*uScale*4.+uSeed);
   variation=(noiseValue-.5)*uStrength;
 }
 vec3 value=vec3(0.);
 if(uMode==0)value=clamp(uColor*image.rgb*(1.+variation),0.,1.);
 else if(uMode==1)value=vec3(uHasImage==1?clamp(scalar(image),.0,1.):clamp(uRoughness+variation*.25,.02,1.));
 else if(uMode==2)value=vec3(uHasImage==1?scalar(image):clamp(uMetallic,0.,1.));
 else if(uMode==3)value=vec3(uHasImage==1?clamp(scalar(image)+uHeight,0.,1.):clamp(.5+uHeight+variation*.10,0.,1.));
 else value=vec3(scalar(image));
 if(uWeather>=0){
  float oxide=uWeather==1?climate.g:0.;
  float dirt=climate.b,wet=climate.r;
  if(uMode==0){
   value=mix(value,vec3(.54,.51,.46),damage.g*.72);
   value=mix(value,vec3(.33,.077,.018),oxide);
   value=mix(value,vec3(.095,.063,.032),dirt);
   value*=1.-.32*wet-.25*climate.a;
  }else if(uMode==1)value=vec3(mix(mix(value.r,.89,max(oxide,dirt)),.13,wet));
  else if(uMode==2)value*=1.-max(oxide,dirt);
  else if(uMode==3)value=clamp(value+vec3(.019*oxide+.01*dirt-.055*damage.g-.16*damage.b-.045*damage.a),0.,1.);
 }
 frag=vec4(mix(previous.rgb,blendLayer(previous.rgb,value,uBlendMode),mask),1.);
}
