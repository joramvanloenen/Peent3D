precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
out vec4 frag;
uniform sampler2D uPosition,uNormal,uEdges,uAO,uTriangle,uRunoff,uDamage,uClimate,uMask,uPaint;
uniform int uRunWidth,uPass,uKind,uCount,uProfile;
uniform sampler2D uDeposits,uFlux;
uniform float uWash;
uniform vec3 uStart,uSupply;
uniform float uDose;
uniform vec4 uStrike[8];
uniform vec3 uAxis[8];
uniform vec3 uPoint[8],uFace[8];
uniform float uForce,uRadius,uRain,uAbrasion,uDust,uSeed,uAngle,uScatter,uIncidence,uCorrosion;
// WEATHER_NOISE
vec4 atlas(int i){return texelFetch(uRunoff,ivec2(i%uRunWidth,i/uRunWidth),0);}
// Advance wet fronts along pre-integrated gravity trajectories from real ledges.
float runoff(vec3 p,float age){
 vec3 id=floor(texture(uTriangle,vUv).rgb+.5);
 int tri=int(dot(id,vec3(1.,256.,65536.)));
 vec4 h=atlas(tri);int start=int(h.g+.5)+65536*int(h.b+.5);
 float flow=0.;
 for(int i=0;i<16;i++){
  if(i>=int(h.r+.5))break;
  int k=start+3*i;vec4 a=atlas(k),b=atlas(k+1);
  vec3 d=b.xyz-a.xyz;float t=clamp(dot(p-a.xyz,d)/max(dot(d,d),1.e-10),0.,1.);
  float travel=a.w+t*length(d);
  float front=age*(.055+.16*uRain)*(.7+.6*weatherHash(vec3(b.w*997.)));
  float r=.012+.027*atlas(k+2).x;
  flow=max(flow,(1.-smoothstep(.0,r,length(p-a.xyz-t*d)))*(1.-smoothstep(front,front+.04,travel)));
 }
 return flow;
}
// Exchange a bounded fraction of moisture with geometric neighbours.
// Reject distant UV neighbours and opposing faces. Precomputed trajectories
// above carry ledge-fed streams over UV cuts.
float exchangeWater(vec3 p,vec3 n,float water,out float front,out float wick){
 wick=0.;
 front=0.;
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
  vec4 neighbor=texture(uClimate,uv);
  wick=max(wick,neighbor.a);
  float other=neighbor.r;
  front=max(front,neighbor.g);

  net+=.028*(other-water);
 }
 return clamp(water+net,0.,1.);
}
void main(){
 vec4 pos=texture(uPosition,vUv);
 if(pos.a<.5){frag=vec4(0.);return;}
 vec3 p=pos.xyz,n=normalize(texture(uNormal,vUv).xyz*2.-1.);
 float coverage=texture(uMask,vUv).r*texture(uPaint,vUv).r;
 ivec2 pixelID=ivec2(gl_FragCoord.xy);
 vec4 damage=texelFetch(uDamage,pixelID,0),climate=texelFetch(uClimate,pixelID,0);
 vec4 deposits=uKind>=4&&uKind!=7?texelFetch(uDeposits,pixelID,0):vec4(0.);
 float pixel=min(.06,max(length(dFdx(p)),length(dFdy(p))));
 float dt=1.;
 if(uKind==6){
  // Sweep a soft capsule between samples, limited to the struck surface.
  vec3 axis=uPoint[0]-uStart;
  float t=clamp(dot(p-uStart,axis)/max(1.e-9,dot(axis,axis)),0.,1.);
  vec3 d=(p-uStart-t*axis)/uRadius;
  float falloff=(1.-smoothstep(.24,1.,length(d)))*smoothstep(.1,.65,dot(n,uFace[0]));
  if(abs(dot(d,uFace[0]))>.38||falloff*coverage<=0.){
   frag=uPass==0?damage:uPass==1?climate:deposits;return;
  }
  dt=uDose*falloff*min(1.,1.6*uRadius/max(.0001,length(axis)));
 }
 vec4 transport=uKind>=4&&uKind!=7?texelFetch(uFlux,pixelID,0):vec4(0.);
 vec4 edges=texture(uEdges,vUv),ao=texture(uAO,vUv);
 float ridge=(1.-smoothstep(0.,.09,edges.r))*smoothstep(8.,85.,edges.b);
 float recess=(1.-smoothstep(.0,.13,edges.g))*smoothstep(6.,80.,edges.a);
 float shelter=clamp(recess+(ao.a>.001?1.-ao.r/ao.a:0.),0.,1.);
 // Keep exact contact profiles and trajectories independent of noise size.
 float frequency=(uPass==0&&(uKind<=1||uKind==4||uKind==7))?1.:weatherScale();
 vec3 detail=p*frequency;
 float span=pixel*frequency;
 float grain=weatherGrain(detail,span);
 float textureGrain=mix(.5,weatherNoise(detail*26.+5.),resolvedDetail(26.,span));
 bool coat=uProfile==0||uProfile==3;
 // Mechanical state: accumulated fatigue, scratch depth, permanent dent, material loss.
 if(uPass==0){
  if(uKind==8){frag=damage;return;}
  if(uKind==0||uKind==1||uKind==4||uKind==7){
   for(int i=0;i<8;i++){
    if(i>=uCount)break;
    vec3 dir=uFace[i],delta=p-uPoint[i];
    float facing=smoothstep(.15,.8,dot(n,dir));
    float shear=0.,pressure=0.;
    if(uKind==7||uKind==4){
     // The worker resolves time of impact, normal energy and frictional slip.
     vec4 strike=uStrike[i];
     float width=max(.52*pixel,strike.x);
     if(facing<=0.||abs(dot(delta,dir))>width*.65)continue;
     float travel=clamp(dot(delta,uAxis[i]),0.,strike.w);
     float lateral=length(delta-travel*uAxis[i]);
     if(lateral>width*1.35)continue;
     float load=facing*(1.+.45*ridge-.23*recess);
     pressure=load*strike.y*(1.-smoothstep(.0,width*(.72+.54*textureGrain),length(delta)));
     float taper=1.-travel/max(strike.w,.0001);
     float edge=max(pixel*.72,width*(.14+.24*grain)*sqrt(taper));
     shear=load*strike.z*taper*(1.-smoothstep(.0,edge,lateral))*(.5+.7*grain);
    }else{
     if(facing<=0.||abs(dot(dir,delta))>uRadius*.48)continue;
     vec3 d=delta/uRadius;
     if(dot(d,d)>10.)continue;
     // A contact has a stable footprint across all its fragments, including split UVs.
     vec3 key=floor(uPoint[i]*997.)+vec3(uSeed,float(i),17.);
     float a=weatherHash(key),b=weatherHash(key+7.),c=weatherHash(key+21.);
     bool cut=uKind==1;
     float angle=uAngle+(!cut?6.283*a:(a-.5)*2.1)*uScatter;
     vec3 t=normalize(cross(abs(dir.y)>.95?vec3(0,0,1):vec3(0,1,0),dir));
     vec3 axis=t*cos(angle)+cross(dir,t)*sin(angle);
     float x=dot(axis,d),y=dot(cross(dir,axis),d);
     float normalLoad=uIncidence;
     float force=uForce*facing*(1.+.32*ridge-.23*recess)*(1.+uScatter*(c-.5)*.44);
     if(cut){
      float s=x/(1.75+uScatter*(b-.5)*2.);
      if(abs(s)>1.||abs(y)>.85)continue;
      float taper=sqrt(max(0.,1.-s*s));
      float path=y-uScatter*(s*s*(c-.5)*.85+.023*sin(7.*s));
      float width=(.025+.034*uForce)*taper*(1.+uScatter*(a-.5));
      float aa=clamp(pixel/uRadius*.48,.008,.135);
      float groove=1.-smoothstep(max(0.,width-aa),width+aa,abs(path));
      float nick=abs(path-(.09+.13*b+.035*s)*sign(c-.5));
      float satellite=(1.-smoothstep(.0,.44*width+aa,nick))*smoothstep(.28,.65,textureGrain);
      shear=force*(1.3-.3*normalLoad)*taper*max(groove,.65*satellite*uScatter)*(.48+.7*grain);
     }else{
      float stretch=1.+uScatter*(b-.5)*.68+.46*(1.-normalLoad);
      vec2 q=vec2(x/stretch,y*stretch+uScatter*x*x*(a-.5)*.6);
      float r=length(q)*(1.+uScatter*(.34*(textureGrain-.5)+.19*(grain-.5)+.19*x));
      pressure=force*(.45+.55*normalLoad)*(1.-smoothstep(.08,1.,r));
     }
    }
    damage.r+=pressure*pressure*.52+shear*.52;
    damage.g+=shear*(coat?.94:.62);
    float yieldPoint=(coat?.48:uProfile==1?.42:.32)*(.88+.24*textureGrain);
    damage.b+=max(0.,pressure-yieldPoint)*.56*(1.-.65*damage.b);
    float threshold=.36+.47*textureGrain+.16*grain;
    if(coat)damage.a=max(damage.a,smoothstep(threshold-.07,threshold+.07,damage.r*(1.+ridge*.5)));
   }
  }
  if(uKind>=4&&uKind!=7){
   float flux=dt*uAbrasion*(.002+.042*ridge+.008*max(n.y,0.))*(.3+grain+textureGrain*.65);
   damage.a+=flux*(coat?1.:.24);
   damage.g+=flux*.24;
   // Oxide undermines the coating permanently. Washing cannot regrow paint.
   if(uProfile==0)damage.a=max(damage.a,smoothstep(.15,.43,climate.g));
  }
  frag=mix(texture(uDamage,vUv),clamp(damage,0.,1.),coverage);return;
 }
 // Fine particles are retained by sheltered pockets and upward faces.
 // The fourth channel is a local clock so brushing never advances distant runoff.
 float trap=clamp(.19+.7*max(n.y,0.)+1.65*shelter+.65*damage.b+.22*damage.g,0.,2.);
 if(uPass==2){
  float wet=climate.r;
  vec3 rates=uSupply*trap*vec3(.11*wet,.052*(1.-.55*wet),.04);
  rates*=.35+textureGrain+.45*grain;
  vec3 retained=deposits.rgb;
  float rinse=uKind==8?uWash*(1.-shelter)*wet:0.;
  retained.r=clamp(retained.r+transport.a,0.,1.)*exp(-.095*rinse);
  retained.gb*=exp(-.13*rinse);
  float shedding=(1.-shelter)*max(0.,1.-max(n.y,0.))*(.012+uWash*wet*.18);
  retained.gb*=exp(-dt*shedding*vec2(.8,1.3));
  vec3 load=1.-(1.-retained)*exp(-rates*dt);
  frag=mix(deposits,vec4(load,min(1024.,deposits.a+dt)),coverage);
  return;
 }
 // Climate state: moisture, oxide, retained sediment and dried runoff.
 float water=0.,sediment=0.;
 if(uKind==2||uKind==3){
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
     vec3 offset=vec3(weatherHash(key),weatherHash(key+3.),weatherHash(key+7.))*2.-1.;
     offset-=uFace[i]*dot(offset,uFace[i]);
     float radius=.035+.155*weatherHash(key+12.);
     drop=max(drop,1.-smoothstep(radius*.55,radius,length(d-1.6*offset)));
    }
    sediment+=drop*uDust*uForce*(.68+.32*grain);
   }
  }
 }
 if(uKind>=4&&uKind!=7){
  float prior=climate.r;
  float front,wick;
  float diffuse=exchangeWater(p,n,prior,front,wick);
  climate.r=clamp(mix(prior,diffuse,min(dt,1.))+transport.r,0.,1.);
  // A persistent stain is independent of oxide depth. Limit repeated
  // rewetting so a single faint trace cannot saturate an entire panel.
  if(uProfile<2){
   float absorb=.79+.35*grain;
   float trail=min(.85,transport.g*absorb);
   float halo=.26*smoothstep(.02,.58,front)*(.45+.65*textureGrain);
   // Short-range capillary bleed across connected, wet paint.
   if(coat)halo=max(halo,wick*.49*smoothstep(.04,.55,climate.r));
   climate.a=max(climate.a,max(trail,halo*min(dt,1.)));
  }
  climate.b=clamp(climate.b+transport.b,0.,1.);
  // Vary wetting along each gravity path. Unbroken tracks otherwise
  // produce a uniform curtain of stains on planar walls.
  float wetting=weatherNoise(detail*vec3(9.,3.,9.)+.52*textureGrain);
  float flow=uRain>0.?runoff(p,deposits.a+dt)*smoothstep(.38,.76,.76*wetting+.24*grain):0.;
  float rain=uKind==8?.53:uRain*(.024+.18*max(n.y,0.)+.19*shelter+.095*damage.b+.045*damage.g+.65*flow);
  float evaporation=.24*(1.-.86*shelter);
  climate.r=clamp(mix(climate.r,rain/evaporation,1.-pow(1.-evaporation,dt)),0.,1.);
  // Direct spray detaches residue even on horizontal faces without downhill links.
  float spray=uKind==8?uWash*(1.-shelter)*climate.r:0.;
  climate.b*=exp(-.11*spray);
  sediment+=1.-exp(-dt*uDust*.105*trap*(.42+.85*grain+.3*textureGrain));
  if(uProfile<2&&uCorrosion>0.){
   // Water attacks exposed substrate and creeps laterally under fractured paint.
   float weak=.52*weatherNoise(detail*5.7+textureGrain*.63)+.31*textureGrain+.17*grain;
   float breach=max(damage.a,smoothstep(.15,.64,damage.g));
   float flaws=smoothstep(.63,.81,weak+.12*ridge+.08*shelter);
   float spread=smoothstep(.045,.35,front)*smoothstep(.24,.57,weak);
   // Sparse coating pores initiate tiny independent corrosion sites.
   // Suppress unresolved seeds before the nonlinear growth threshold.
   float pore=coat?smoothstep(.79,.94,weatherNoise(detail*104.+37.))
     *resolvedDetail(104.,span)*smoothstep(.33,.63,weak):0.;
   float exposure=coat?max(pore,max(breach,spread*max(.15,flaws))) : 1.;
   float activeSites=.035+1.6*smoothstep(.39,.73,weak);
   float rate=.22*uCorrosion*exposure*climate.r*
    ((activeSites+1.8*pore)*(.65+2.6*shelter)+.38*shelter+.95*damage.g+.85*damage.b+1.6*spread);
   climate.g+=(1.-exp(-dt*rate))*(1.-climate.g);
  }
 }
 climate.r+=water;climate.b+=sediment*(1.-climate.b);
 frag=mix(texture(uClimate,vUv),clamp(climate,0.,1.),coverage);
}
