precision highp float;
precision highp sampler2D;
precision highp int;
uniform sampler2D uDeposits,uSubstrate;
uniform int uSubstrateMode;
uniform int uHasDeposits;
uniform float uRustSaturation;
in vec2 vUv;
uniform sampler2D uPrevious,uDamage,uClimate;
uniform int uWeather;
uniform float uRelief;
// WEATHER_NOISE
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
// Sparse, tapered fragments in small object-space cells. The short axis
// follows the surface plane so a fragment reads as a flake rather than a dot.
float leafBits(vec3 p,vec3 n,float amount){
 vec3 cell=floor(p*31.),q=fract(p*31.)-.5;
 float seed=weatherHash(cell);
 float angle=6.283*weatherHash(cell+7.);
 vec3 t=normalize(cross(abs(n.y)>.95?vec3(0,0,1):vec3(0,1,0),n));
 vec3 axis=t*cos(angle)+cross(n,t)*sin(angle);
 float x=dot(q,axis),y=dot(q,cross(n,axis));
 float tip=abs(x)*2.9+abs(y+.32*x*x)*7.4+abs(dot(n,q))*2.5;
 return (1.-smoothstep(.72,1.08,tip))*smoothstep(seed,seed+.06,amount*.65);
}
vec3 rustColor(vec3 c){
 return mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,uRustSaturation);
}
void main(){
 vec4 pos=texture(uPosition,vUv);
 if(pos.a<.5){frag=vec4(0.);return;}
 float footprint=max(length(dFdx(pos.xyz)),length(dFdy(pos.xyz)));
 vec3 n=normalize(texture(uNormal,vUv).rgb*2.-1.);
 float mask=texture(uSmartMask,vUv).r*texture(uPaint,vUv).r*uOpacity;
 vec3 initial=uMode==0?vec3(.65):uMode==1?vec3(.65):uMode==3?vec3(.5):uMode==4?vec3(.5,.5,1.):uMode==5?vec3(1.):vec3(0.);
 vec4 previous=uHasPrevious==1?texture(uPrevious,vUv):vec4(initial,1.);
 vec4 damage=vec4(0.),climate=vec4(0.);
 if(uWeather>=0){
  damage=texture(uDamage,vUv);climate=texture(uClimate,vUv);

 }
 bool coat=uWeather==0||uWeather==3;
 float loss=coat?max(damage.a,smoothstep(.18,.78,damage.g)):0.;
 if(uMode>=4)mask*=1.-loss;
 bool missing=uHasImage==0&&uTexturesOnly==1;
 if(uHasImage==0&&((missing&&uWeather<0)||uMode>=4)){frag=vec4(previous.rgb,1.);return;}
 if(uMode==4){
   vec3 detail=uProjection==1?triplanarNormal(pos.xyz*uScale,n):unpackNormal(texture(uImage,vUv*uScale).rgb);
   vec3 base=normalize(previous.rgb*2.-1.);
   frag=vec4(normalize(mix(base,detail,mask))*.5+.5,1.);return;
 }
 vec4 image=uHasImage==1?(uProjection==1?triplanarImage(pos.xyz*uScale,n):texture(uImage,vUv*uScale)):vec4(1.);
 float variation=0.;
 if(!missing&&uStrength>0.0001&&(uMode==0||(uHasImage==0&&(uMode==1||uMode==3)))){
   float noiseValue=uProjection==1?triplanarNoise(pos.xyz*uScale*3.+uSeed,n):fbm(vUv*uScale*4.+uSeed);
   variation=(noiseValue-.5)*uStrength;
 }
 vec3 value=vec3(0.);
 if(uMode==0)value=clamp(uColor*image.rgb*(1.+variation),0.,1.);
 else if(uMode==1)value=vec3(uHasImage==1?clamp(scalar(image),.0,1.):clamp(uRoughness+variation*.25,.02,1.));
 else if(uMode==2)value=vec3(uHasImage==1?scalar(image):clamp(uMetallic,0.,1.));
 else if(uMode==3)value=vec3(uHasImage==1?clamp(scalar(image)+uHeight,0.,1.):clamp(.5+uHeight+variation*.10,0.,1.));
 else value=vec3(scalar(image));
 // Resolve coat loss before adding the surface deposits. A chip reveals the
 // previous material but the dent and oxide still belong to this contact.
 value=missing?previous.rgb:blendLayer(previous.rgb,value,uBlendMode);
 if(uWeather>=0&&uMode<4){
  vec3 deposits=uHasDeposits==1?texture(uDeposits,vUv).rgb:vec3(0.);
  // Skip expensive object-space particle shading on unpainted texels.
  if(!any(greaterThan(damage+climate,vec4(0.)))&&!any(greaterThan(deposits,vec3(0.)))){
   frag=vec4(mix(previous.rgb,value,mask),1.);return;
  }
  vec3 p=pos.xyz*weatherScale();
  footprint*=weatherScale();
  float fine=weatherGrain(p,footprint);
  float flakes=mix(.5,weatherNoise(p*26.+5.),resolvedDetail(26.,footprint));
  float mottle=weatherNoise(p*6.4+.55*flakes);
  float tooth=.58*flakes+.42*fine;
  float age=uWeather<2?climate.g:0.;
  float front=age*(.72+.65*tooth);
  float stain=smoothstep(.01,.17,front);
  float scale=smoothstep(.11,.29,front);
  float pit=smoothstep(.32,.85,front+.42*(.5-tooth))*scale;
  float lip=4.*loss*(1.-loss);
  float cut=damage.g,dent=damage.b,dirt=climate.b,wet=climate.r;
  float crust=scale*smoothstep(.27,.75,tooth);
  float mud=deposits.r*smoothstep(.13,.62,tooth+.24*deposits.r);
  float sand=deposits.g*mix(.09,smoothstep(.62,.85,weatherNoise(p*185.+13.)),resolvedDetail(185.,footprint));
  float leaf=leafBits(p,n,deposits.b)*resolvedDetail(95.,footprint);
  float dust=clamp(dirt*(.53+.92*tooth),0.,1.);
  float cover=max(max(dust,mud),max(sand,leaf));
  vec3 intact=value;
  // Shade the substrate first, then composite surviving paint over it.
  if(coat){
   vec3 steel=uMode==0?vec3(.18,.19,.20):uMode==1?vec3(.44):uMode==2?vec3(.93):vec3(.5);
   value=uSubstrateMode==1?texture(uSubstrate,vUv).rgb:(uWeather==0?steel:previous.rgb);
  }
  if(uMode==0){
   // Warm primer at torn paint, polished steel inside a fresh groove.

   value=mix(value,vec3(.54,.53,.49),cut*(coat?.36:.78));
   vec3 iron=mix(vec3(.048,.011,.014),vec3(.285,.054,.013),smoothstep(.2,.72,mottle+.5*(fine-.5)));
   vec3 ochre=mix(vec3(.24,.046,.009),vec3(.59,.21,.036),tooth);
   vec3 rust=mix(ochre,iron,smoothstep(.14,.55,front+.4*(mottle-.5)));
   rust*=.58+.88*fine-.38*pit;
   value=mix(value,rustColor(vec3(.32,.14,.05)),.56*stain);
   value=mix(value,rustColor(rust),scale);

   if(coat){
    value=mix(intact,value,loss);
    value=mix(value,vec3(.48,.37,.24),lip*.36);
   }
   // Absorbed iron tints surviving paint without lifting its surface.
   if(uWeather<2){
    float bleed=coat?(1.-loss)*.32*smoothstep(.012,.23,age):0.;
    float tint=clamp(climate.a+bleed,0.,1.)*(.76+.24*tooth);
    vec3 pigment=mix(vec3(.54,.235,.066),vec3(.19,.052,.016),tint);
    value=mix(value,rustColor(pigment),tint*(1.-.78*scale*(coat?loss:1.)));
   }
   value*=1.-.19*wet;
   value=mix(value,mix(vec3(.125,.093,.064),vec3(.52,.43,.305),tooth),dust);
   value=mix(value,mix(vec3(.12,.078,.048),vec3(.033,.021,.014),wet)*(.55+.84*tooth),mud);
   value=mix(value,vec3(.36,.265,.145)*(.58+.65*fine),sand);
   value=mix(value,mix(vec3(.048,.038,.012),vec3(.24,.119,.034),flakes),leaf);
  }else if(uMode==1){
   float rough=mix(value.r,.26,cut);
   rough=mix(mix(rough,.73+.25*tooth,scale),.13,wet*(1.-.73*scale));
   if(coat)rough=mix(intact.r,rough,loss);
   value=vec3(mix(rough,.91-.37*wet*mud,cover));
  }else if(uMode==2){
   value=mix(value,vec3(.94),cut)*(1.-scale);
   if(coat)value=mix(intact,value,loss);
   value*=1.-cover;
  }else{
   float rim=smoothstep(.003,.032,dent)*(1.-smoothstep(.032,.092,dent));
   float oxide=.012*stain*(1.-scale)+.027*crust-.082*pit+.034*scale*(fine-.5);
   if(coat){
    // Leave room for scale below the original paint surface.
    float steel=min(value.r,intact.r-.052*uRelief);
    value=vec3(mix(intact.r,steel+oxide*uRelief,loss));
   }else value+=vec3(oxide*uRelief);
   float relief=.018*lip+.011*rim-.21*dent-.064*cut-(coat?0.:.032*damage.a);
   relief+=dust*(.009+.021*fine)+mud*(.043+.033*tooth)+.021*sand+.035*leaf;

   value=clamp(value+vec3(uRelief*relief),0.,1.);
  }
 }
 frag=vec4(mix(previous.rgb,value,mask),1.);
}
