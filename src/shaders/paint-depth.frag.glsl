precision highp float;
in vec3 vView;
flat in float vTriangle;
out vec4 frag;
void main(){
  // Reciprocal eye depth is affine in screen space, even with perspective.
  // Its derivatives reconstruct the visible face at a subpixel location
  // instead of comparing imprecise nearest-neighbour depth values on slopes.
  float invDepth=1./max(.000001,-vView.z);
  frag=vec4(invDepth,dFdx(invDepth),dFdy(invDepth),vTriangle);
}
