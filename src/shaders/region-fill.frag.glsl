precision highp float;
precision highp int;
in vec2 vUv;
uniform sampler2D uPrevious;
uniform sampler2D uTriangleIndex;
uniform sampler2D uRegions;
uniform int uMode;
uniform int uSelected;
uniform float uValue;
out vec4 frag;
void main(){
  vec4 previous=texture(uPrevious,vUv);
  vec4 id=texture(uTriangleIndex,vUv);
  if(id.a<.5){frag=previous;return;}
  int triangle=int(id.r+.5)+256*int(id.g+.5)+65536*int(id.b+.5);
  int region=triangle;
  if(uMode!=0){
    int width=textureSize(uRegions,0).x;
    vec4 labels=texelFetch(uRegions,ivec2(triangle%width,triangle/width),0);
    region=int(labels[uMode-1]);
  }
  frag=region==uSelected?vec4(vec3(uValue),1.):previous;
}
