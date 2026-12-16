precision highp float;
in vec2 vUv;
uniform sampler2D uGenerated;
uniform sampler2D uPaintOverride;
out vec4 frag;
void main(){
 float original=texture(uGenerated,vUv).r;
 vec4 correction=texture(uPaintOverride,vUv);
 float a=clamp(correction.a,0.,1.);
 float override=a>.00001?clamp(correction.r/a,0.,1.):0.;
 float value=mix(original,override,a);
 frag=vec4(vec3(value),1.);
}