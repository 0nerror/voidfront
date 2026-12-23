in vec4 aFlare;   // xyz local position, size in metres
uniform float uThrottle, uBoost, uTime, uSwell;
out vec2 vP;
void main() {
  vP = position.xy * 2.0;
  vec4 v = viewMatrix * modelMatrix * vec4(aFlare.xyz, 1.0);
  float flick = 1.0 + 0.06 * sin(uTime * 53.0 + aFlare.x * 5.0);
  float s = aFlare.w * (0.45 + 0.55 * uThrottle + 0.7 * uBoost) * flick * uSwell;
  v.xyz += normalize(-v.xyz) * aFlare.w * 0.4;
  v.xy += position.xy * 2.0 * s;
  gl_Position = projectionMatrix * v;
}
