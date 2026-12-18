precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 vUv;
uniform sampler2D uPosition;
uniform sampler2D uTriangleIndex;
uniform sampler2D uFeatureSegments;
uniform int uFeatureWidth;
uniform int uFeatureSegmentStart;
uniform float uAngleThreshold;
out vec4 frag;
void main(){
   vec4 pos=texture(uPosition,vUv);
   // Channel A is a genuine angle, NOT alpha coverage. Invalid pixels have
   // neither convex nor concave features, even next to UV gutters.
   if(pos.a<.5){frag=vec4(32.,32.,0.,0.);return;}
   vec3 encoded=texture(uTriangleIndex,vUv).rgb;
   int triangle=int(encoded.r+.5)+256*int(encoded.g+.5)+65536*int(encoded.b+.5);
   vec4 header=texelFetch(uFeatureSegments,ivec2(triangle%uFeatureWidth,triangle/uFeatureWidth),0);
   int count=int(header.r+.5);
   int start=int(header.g+.5)+65536*int(header.b+.5);
   float convex=32.,concave=32.,convexAngle=0.,concaveAngle=0.;
   for(int i=0;i<24;i++){
     if(i>=count)break;
     int groupIndex=start+i/4;
     vec4 ids=texelFetch(uFeatureSegments,ivec2(groupIndex%uFeatureWidth,groupIndex/uFeatureWidth),0);
     int ia=uFeatureSegmentStart+int(round(ids[i%4]))*2;
     vec4 a=texelFetch(uFeatureSegments,ivec2(ia%uFeatureWidth,ia/uFeatureWidth),0);
     int ib=ia+1;
     vec3 b=texelFetch(uFeatureSegments,ivec2(ib%uFeatureWidth,ib/uFeatureWidth),0).xyz;
     float angle=a.w;
     if(abs(angle)<uAngleThreshold)continue;
     vec3 d=b-a.xyz;
     float t=clamp(dot(pos.xyz-a.xyz,d)/max(dot(d,d),1e-12),0.,1.);
     float dist=length(pos.xyz-(a.xyz+t*d));
     if(angle>0. && dist<convex){convex=dist;convexAngle=angle;}
     if(angle<0. && dist<concave){concave=dist;concaveAngle=-angle;}
   }
   frag=vec4(convex,concave,convexAngle,concaveAngle);
}
