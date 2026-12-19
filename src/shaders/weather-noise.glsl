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
