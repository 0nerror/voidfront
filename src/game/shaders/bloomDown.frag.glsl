precision highp float;
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uThreshold;   // > 0 on the first level only
vec3 tap(vec2 o) {
  vec3 c = max(texture(tMap, vUv + o * uTexel).rgb, 0.0);
  if (uThreshold > 0.0) {
    float m = max(c.r, max(c.g, c.b));
    c *= smoothstep(uThreshold, uThreshold * 1.6, m);
    c = min(c, 4.0) / (1.0 + 0.1 * m);
  }
  return c;
}
void main() {
  vec3 c = tap(vec2(0.0)) * 4.0 + tap(vec2(-1, -1)) + tap(vec2(1, -1)) + tap(vec2(-1, 1)) + tap(vec2(1, 1));
  outColor = vec4(c / 8.0, 1.0);
}
