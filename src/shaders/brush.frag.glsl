precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uPrevious;
uniform sampler2D uPosition;
uniform sampler2D uNormal;
uniform sampler2D uTriangleIndex;
uniform sampler2D uScreenDepth;
uniform int uProjectionMode;
uniform mat4 uView;
uniform mat4 uProjection;
uniform vec2 uScreenSize; // logical viewport pixels, bottom-left origin
uniform vec3 uPoints[16];
uniform vec3 uNormals[16];
uniform float uPressures[16];
uniform vec4 uTipData[16]; // signed radius, signed roundness, angle radians, transfer
uniform sampler2D uTipTexture;
uniform int uCount;
uniform float uRadius;
uniform float uHardness;
uniform float uStrength;
uniform int uEditMode; // 0=layer mask, 1=painted effect override, 2=restore generated
uniform float uValue;  // 0=black, 1=white
out vec4 frag;
bool screenVisible(vec2 uv,float depth,float triangle){
 // The four surrounding sample centres cover subpixel creases and UV
 // endpoints. Exact triangle IDs prevent precision/slope artefacts, while
 // the reciprocal-depth plane test also covers tiny visible triangles and
 // smooth adjacent faces. No normal-facing cutoff: visibility is geometric.
 ivec2 extent=textureSize(uScreenDepth,0);
 vec2 p=uv*vec2(extent)-.5;
 ivec2 base=ivec2(floor(p));
 for(int y=0;y<2;y++)for(int x=0;x<2;x++){
   ivec2 cell=base+ivec2(x,y);
   if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,extent)))continue;
   vec4 sampleDepth=texelFetch(uScreenDepth,cell,0);
   if(sampleDepth.a<.5)continue;
   if(sampleDepth.a==triangle)return true;
   float invDepth=sampleDepth.r+dot(sampleDepth.gb,p-vec2(cell));
   // Position bakes are half-float in normalized model units (span 2.5).
   // Keep the epsilon small enough not to project through nearby surfaces.
   if(invDepth>0.&&abs(1./invDepth-depth)<.0015)return true;
 }
 return false;
}
void main(){
 vec4 previous=texture(uPrevious,vUv);
 vec4 position=texture(uPosition,vUv);
 if(position.a<.5){frag=previous;return;}
 bool projected=uProjectionMode==1;
 vec3 n=projected?vec3(0.,0.,1.):normalize(texture(uNormal,vUv).rgb*2.-1.);
 vec3 brushPosition=position.xyz;
 vec2 screenUV=vec2(0.);
 float eyeDepth=0.;
 if(projected){
   vec4 eye=uView*vec4(position.xyz,1.);
   vec4 clip=uProjection*eye;
   if(clip.w<=0.){frag=previous;return;}
   vec3 ndc=clip.xyz/clip.w;
   if(any(greaterThan(abs(ndc),vec3(1.)))){frag=previous;return;}
   screenUV=ndc.xy*.5+.5;
   brushPosition=vec3(screenUV*uScreenSize,0.);
   eyeDepth=-eye.z;
 }
 float total=0.;
 // Collect a complete handful of stroke points in ONE GPU pass.
 // More than one dab per render drastically reduces shader dispatch overhead.
 for(int i=0;i<16;i++){
   if(i>=uCount)break;
   vec3 delta=brushPosition-uPoints[i];
   vec4 tip=uTipData[i];
   float radius=max(uRadius*abs(tip.x),.00001);
   // Cheap spherical bound before calculating tangent space and sampling.
   if(dot(delta,delta)>radius*radius*3.)continue;
   vec3 normal=normalize(uNormals[i]);
   vec3 axis=normalize(abs(normal.y)<.95?cross(normal,vec3(0.,1.,0.)):
     cross(normal,vec3(1.,0.,0.)));
   vec3 lateral=normalize(cross(normal,axis));
   vec2 xy=projected?delta.xy:vec2(dot(delta,axis),dot(delta,lateral));
   float c=cos(tip.z),sn=sin(tip.z);
   vec2 local=vec2(c*xy.x+sn*xy.y,-sn*xy.x+c*xy.y)/radius;
   local.x*=sign(tip.x);
   local.y*=sign(tip.y)/max(abs(tip.y),.025);
   if(any(greaterThan(abs(local),vec2(1.))))continue;
   float coverage=texture(uTipTexture,local*.5+.5).r;
   float orientation=projected?1.:smoothstep(-.05,.30,dot(n,normal));
   if(!projected){
     float depth=abs(dot(delta,normal))/radius;
     coverage*=1.-smoothstep(clamp(uHardness,.01,.99),1.,depth);
   }
   float m=clamp(coverage*orientation*uStrength*uPressures[i]*tip.w,0.,1.);
   total=1.-(1.-total)*(1.-m);
 }
 if(total<.00001){frag=previous;return;}
 if(projected){
   vec3 encoded=texture(uTriangleIndex,vUv).rgb;
   float triangle=encoded.r+256.*encoded.g+65536.*encoded.b+1.;
   if(!screenVisible(screenUV,eyeDepth,triangle)){frag=previous;return;}
 }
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
