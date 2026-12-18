precision highp float;
in vec3 position;
in float aTriangleId;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
out vec3 vView;
flat out float vTriangle;
void main(){
  vec4 view=modelViewMatrix*vec4(position,1.);
  vView=view.xyz;
  vTriangle=aTriangleId+1.;
  gl_Position=projectionMatrix*view;
}
