// Continuous object-space variation, shared across UV islands and PBR channels.
float weatherHash(vec3 p){
 // Integer avalanche avoids diagonal bands on axis-aligned panels.
 uvec3 k=uvec3(ivec3(floor(p)));
 uint h=k.x*1597334677u^k.y*3812015801u^k.z*2798796415u;
 h=(h^(h>>16u))*0x7feb352du;
 h=(h^(h>>15u))*0x846ca68bu;
 return float(h^(h>>16u))*(1./4294967296.);
}
float weatherNoise(vec3 p){
 vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 vec4 a=vec4(weatherHash(i),weatherHash(i+vec3(1,0,0)),weatherHash(i+vec3(0,1,0)),weatherHash(i+vec3(1,1,0)));
 i.z+=1.;
 vec4 b=vec4(weatherHash(i),weatherHash(i+vec3(1,0,0)),weatherHash(i+vec3(0,1,0)),weatherHash(i+vec3(1,1,0)));
 vec4 h=mix(a,b,f.z);
 vec2 row=mix(h.xz,h.yw,f.x);
 return mix(row.x,row.y,f.y);
}
uniform float uNoiseSize;
float weatherScale(){return 1./clamp(uNoiseSize,.25,4.);}
float resolvedDetail(float frequency,float footprint){
 return 1.-smoothstep(.55,1.25,frequency*footprint);
}
// Fixed object-space frequencies keep the pattern stable when resizing.
// Fade out sub-texel detail rather than sampling ever finer aliased noise.
float weatherGrain(vec3 p,float footprint){
 float v=mix(.5,weatherNoise(p*59.+31.),resolvedDetail(59.,footprint));
 v=mix(v,weatherNoise(p*113.+17.),.61*resolvedDetail(113.,footprint));
 if(footprint<.007)v=mix(v,weatherNoise(p*237.+47.),.42*resolvedDetail(237.,footprint));
 return v;
}
