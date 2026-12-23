in vec4 aPuff;    // world position, radius
in vec4 aState;   // age 0..1, seed, heat 0..1, kind (0 fire, 1 smoke, 2 exhaust)
out vec2 vP;
out vec3 vView;
flat out float vRadius;
flat out vec4 vState;
void main() {
  vP = position.xy * 2.0;
  vState = aState;
  vRadius = aPuff.w;
  vec4 v = viewMatrix * vec4(aPuff.xyz, 1.0);
  vView = v.xyz;
  v.xy += position.xy * 2.0 * aPuff.w * 1.25;
  gl_Position = projectionMatrix * v;
}
