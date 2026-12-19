precision highp float;
precision highp sampler2D;
uniform sampler2D uTexture;
out vec4 frag;
void main(){
 vec4 center=texelFetch(uTexture,ivec2(gl_FragCoord.xy),0);
 if(center.a>.5){frag=center;return;}
 vec4 best=center;
 float dist=100.;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   if(x==0&&y==0)continue;
   vec4 p=texelFetch(uTexture,clamp(ivec2(gl_FragCoord.xy)+ivec2(x,y),ivec2(0),textureSize(uTexture,0)-1),0);
   float d=float(x*x+y*y);
   if(p.a>.5&&d<dist){best=p;dist=d;}
 }
 frag=best;
}
