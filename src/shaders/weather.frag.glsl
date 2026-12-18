precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
out vec4 frag;
uniform sampler2D uPosition,uNormal,uEdges,uAO,uTriangle,uRunoff,uDamage,uClimate,uMask,uPaint;
uniform int uRunWidth,uPass,uKind,uCount,uProfile;
uniform vec3 uPoint[8],uFace[8];
uniform float uForce,uRadius,uRain,uAbrasion,uDust,uTime,uSeed,uAngle;
float hash(vec3 p){
 p=fract(p*vec3(.1031,.103,.0973));p+=dot(p,p.yzx+33.33);
 return fract((p.x+p.y)*p.z);
}
vec4 atlas(int i){return texelFetch(uRunoff,ivec2(i%uRunWidth,i/uRunWidth),0);}
// Advance wet fronts along pre-integrated gravity trajectories from real ledges.
float runoff(vec3 p){
 vec3 id=floor(texture(uTriangle,vUv).rgb+.5);
 int tri=int(dot(id,vec3(1.,256.,65536.)));
 vec4 h=atlas(tri);int start=int(h.g+.5)+65536*int(h.b+.5);
 float flow=0.;
 for(int i=0;i<16;i++){
  if(i>=int(h.r+.5))break;
  int k=start+3*i;vec4 a=atlas(k),b=atlas(k+1);
  vec3 d=b.xyz-a.xyz;float t=clamp(dot(p-a.xyz,d)/max(dot(d,d),1.e-10),0.,1.);
  float travel=a.w+t*length(d);
  float front=uTime*(.055+.16*uRain)*(.7+.6*hash(vec3(b.w)));
  float r=.012+.027*atlas(k+2).x;
  flow=max(flow,(1.-smoothstep(.0,r,length(p-a.xyz-t*d)))*(1.-smoothstep(front,front+.04,travel)));
 }
 return flow;
}
// Exchange a bounded fraction of moisture with geometric neighbours.
// Reject distant UV neighbours and opposing faces. Precomputed trajectories
// above carry ledge-fed streams over UV cuts.
float exchangeWater(vec3 p,vec3 n,float water){
 vec2 texel=1./vec2(textureSize(uClimate,0));
 float net=0.;
 for(int i=0;i<4;i++){
  vec2 stepUV=i==0?vec2(1,0):i==1?vec2(-1,0):i==2?vec2(0,1):vec2(0,-1);
  vec2 uv=vUv+texel*stepUV;
  vec4 q=texture(uPosition,uv);
  vec3 d=q.xyz-p;
  float dist=length(d);
  if(q.a<.5||dist<.00001||dist>.09||abs(dot(n,d))>.25*dist)continue;
  vec3 otherNormal=texture(uNormal,uv).rgb*2.-1.;
  if(dot(n,otherNormal)<.8)continue;
  float other=texture(uClimate,uv).r;
  float slope=d.y/dist;
  net+=.034*(other-water)+.16*(max(slope,0.)*other-max(-slope,0.)*water);
 }
 return clamp(water+net,0.,1.);
}
void main(){
 vec4 pos=texture(uPosition,vUv);
 if(pos.a<.5){frag=vec4(0.);return;}
 vec3 p=pos.xyz,n=normalize(texture(uNormal,vUv).xyz*2.-1.);
 float coverage=texture(uMask,vUv).r*texture(uPaint,vUv).r;
 vec4 damage=texture(uDamage,vUv),climate=texture(uClimate,vUv);
 vec4 edges=texture(uEdges,vUv),ao=texture(uAO,vUv);
 float ridge=(1.-smoothstep(0.,.09,edges.r))*smoothstep(8.,85.,edges.b);
 float recess=(1.-smoothstep(.0,.13,edges.g))*smoothstep(6.,80.,edges.a);
 float shelter=clamp(recess+(ao.a>.001?1.-ao.r/ao.a:0.),0.,1.);
 float grain=hash(floor(p*135.)),textureGrain=hash(floor(p*43.));
 bool coat=uProfile==0;
 // Mechanical state: accumulated fatigue, scratch depth, permanent dent, material loss.
 if(uPass==0){
  if(uKind==0||uKind==1||uKind==4){
   for(int i=0;i<8;i++){
    if(i>=uCount)break;
    vec3 dir=uFace[i],delta=p-uPoint[i];
    float facing=smoothstep(.15,.8,dot(n,dir));
    if(facing<=0.||abs(dot(dir,delta))>uRadius*.48)continue;
    float angle=uAngle+(uCount==1?0.:6.283*hash(vec3(float(i),uSeed,3.)));
    vec3 t=normalize(cross(abs(dir.y)>.95?vec3(0,0,1):vec3(0,1,0),dir));
    vec3 axis=t*cos(angle)+cross(dir,t)*sin(angle);
    float along=dot(axis,delta);
    float r=length(delta)/uRadius;
    float pressure=uForce*facing*max(0.,1.-r*r);
    float line=length(delta-axis*clamp(along,-1.7*uRadius,1.7*uRadius))/uRadius;
    float shear=uForce*facing*(1.-smoothstep(.025,.105,line))*(.68+.32*grain);
    if(uKind==1)pressure=0.;
    if(uKind==0)shear*=.45;
    damage.r+=pressure*pressure*.52+shear*.29;
    damage.g+=shear*(coat?.85:.48);
    damage.b+=max(0.,pressure-(coat?.84:.54))*.55;
    float threshold=.52+.28*textureGrain+.2*grain;
    if(coat)damage.a=max(damage.a,smoothstep(threshold-.12,threshold+.12,damage.r*(1.+ridge*.5)));
   }
  }
  if(uKind==4||uKind==5){
   float flux=uAbrasion*(.002+.042*ridge+.008*max(n.y,0.))*(.3+grain+textureGrain*.65);
   damage.a+=flux*(coat?1.:.24);
   damage.g+=flux*.24;
  }
  frag=mix(texture(uDamage,vUv),clamp(damage,0.,1.),coverage);return;
 }
 // Climate state: moisture, oxide, retained sediment and dried runoff.
 float water=0.,sediment=0.;
 if(uKind==2||uKind==3||uKind==4){
  for(int i=0;i<8;i++){
   if(i>=uCount)break;
   vec3 d=(p-uPoint[i])/uRadius;
   if(dot(n,uFace[i])<.25||abs(dot(d,uFace[i]))>.48||dot(d,d)>6.25)continue;
   float r=length(d);
   if(uKind==2)water+=uForce*(1.-smoothstep(.1,1.,r));
   else{
    float drop=1.-smoothstep(.2,.6,r);
    for(int j=0;j<12;j++){
     vec3 key=vec3(float(j),float(i),uSeed);
     vec3 offset=vec3(hash(key),hash(key+3.),hash(key+7.))*2.-1.;
     offset-=uFace[i]*dot(offset,uFace[i]);
     float radius=.035+.155*hash(key+12.);
     drop=max(drop,1.-smoothstep(radius*.55,radius,length(d-1.6*offset)));
    }
    sediment+=drop*uDust*uForce*(.68+.32*grain);
   }
  }
 }
 if(uKind==4||uKind==5){
  float prior=climate.r;
  climate.r=exchangeWater(p,n,prior);
  float flow=uRain>0.?runoff(p):0.;
  float rain=uRain*(.024+.18*max(n.y,0.)+.19*shelter+.65*flow);
  float evaporation=.24*(1.-.86*shelter);
  climate.r=clamp(climate.r*(1.-evaporation)+rain,0.,1.);
  climate.a+=(flow*climate.r*.15+max(0.,prior-climate.r)*.22)*(1.-climate.a);
  climate.b*=1.-.12*flow*climate.r;
  sediment+=uDust*.025*(max(n.y,0.)+.45*shelter)*grain;
  float exposed=coat?max(damage.a,smoothstep(.25,.85,damage.g)):1.;
  float rate=uProfile!=1?0.:.075*exposed*climate.r*(.24+2.7*shelter+.48*damage.g)*(.3+grain+textureGrain*.35);
  climate.g+=rate*(1.-climate.g);
 }
 climate.r+=water;climate.b+=sediment*(1.-climate.b);
 frag=mix(texture(uClimate,vUv),clamp(climate,0.,1.),coverage);
}
