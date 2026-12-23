out vec2 vP;
out float vDepth;
void main() {
  vP = position.xy;
  vec4 v = modelViewMatrix * vec4(position, 1.0);
  vDepth = -v.z;
  gl_Position = projectionMatrix * v;
}
