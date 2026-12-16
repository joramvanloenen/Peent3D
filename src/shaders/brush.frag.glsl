precision highp float;
in vec2 vUv;
uniform sampler2D uPrevious;
uniform sampler2D uPosition;
uniform sampler2D uNormal;
uniform vec3 uPoints[16];
uniform vec3 uNormals[16];
uniform float uPressures[16];
uniform int uCount;
uniform float uRadius;
uniform float uHardness;
uniform float uStrength;
uniform float uGrain;
uniform float uSeed;
uniform int uBrushShape;
uniform int uEditMode; // 0=layer mask, 1=painted effect override, 2=restore generated
uniform float uValue;  // 0=black, 1=white
out vec4 frag;
float hash(vec3 p){
 p=fract(p*.1031);p+=dot(p,p.yzx+33.33);
 return fract((p.x+p.y)*p.z);
}
float noise3(vec3 p){
 vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 float a=hash(i),b=hash(i+vec3(1,0,0));
 float c=hash(i+vec3(0,1,0)),d=hash(i+vec3(1,1,0));
 float e=hash(i+vec3(0,0,1)),g=hash(i+vec3(1,0,1));
 float h=hash(i+vec3(0,1,1)),j=hash(i+vec3(1,1,1));
 return mix(mix(mix(a,b,f.x),mix(c,d,f.x),f.y),
            mix(mix(e,g,f.x),mix(h,j,f.x),f.y),f.z);
}
void main(){
 vec4 previous=texture(uPrevious,vUv);
 vec4 position=texture(uPosition,vUv);
 if(position.a<.5){frag=previous;return;}
 vec3 n=normalize(texture(uNormal,vUv).rgb*2.-1.);
 float total=0.;
 // Collect a complete handful of stroke points in ONE GPU pass.
 // More than one dab per render drastically reduces shader dispatch overhead.
 for(int i=0;i<16;i++){
   if(i>=uCount)break;
   vec3 delta=position.xyz-uPoints[i];
   float d=length(delta);
   if(d>uRadius)continue;
   float t=clamp(d/max(uRadius,1.e-5),0.,1.);
   float inner=clamp(uHardness,.01,.99);
   float falloff=1.-smoothstep(inner,1.,t);
   float orientation=smoothstep(-.05,.30,dot(n,normalize(uNormals[i])));
   float shape=1.;
   if(uBrushShape==1){
     // Scattered grain follows object space, not UV islands.
     float gr=noise3(position.xyz*max(8.,75./max(uRadius,.01))+uSeed);
     shape=smoothstep(.35,.76,gr);
   }else if(uBrushShape==2){
     vec3 axis=normalize(abs(uNormals[i].y)<.95?cross(uNormals[i],vec3(0.,1.,0.)):
       cross(uNormals[i],vec3(1.,0.,0.)));
     vec3 lateral=normalize(cross(uNormals[i],axis));
     float x=dot(delta,axis)/max(uRadius,.001),y=dot(delta,lateral)/max(uRadius,.001);
     shape=(1.-smoothstep(.06,.3,abs(y)+.07*sin(x*35.+uSeed)))
         *(1.-smoothstep(.8,1.,abs(x)));
   }
   float grain=mix(1.,shape,clamp(uGrain,0.,1.));
   float m=clamp(falloff*orientation*uStrength*uPressures[i]*grain,0.,1.);
   total=1.-(1.-total)*(1.-m);
 }
 if(total<.00001){frag=previous;return;}
 if(uEditMode==0){
   // Classic painted layer mask: white reveals, black conceals.
   float value=mix(previous.r,uValue,total);
   frag=vec4(vec3(value),1.);
 }else{
   // Effect strokes are NON-DESTRUCTIVE RGBA overrides. Alpha represents
   // how much of the generated mask is replaced; RGB is premultiplied.
   float oldA=clamp(previous.a,0.,1.);
   float oldValue=oldA>.00001?previous.r/oldA:uValue;
   float newA=uEditMode==2 ? oldA*(1.-total)
                           : oldA+(1.-oldA)*total;
   float value=uEditMode==2?oldValue:mix(oldValue,uValue,oldA<.00001?1.:total);
   frag=vec4(vec3(value*newA),newA);
 }
}