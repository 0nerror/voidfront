precision highp float;
layout(location = 0) out vec4 outColor;
in vec2 vP;
uniform vec3 uCoreColor, uMidColor, uOuterColor, uBoostColor;
uniform float uThrottle, uBoost;
void main() {
  float r = length(vP);
  vec2 q = abs(vP);
  float spike = 1.0 - smoothstep(0.0, 0.035, q.y * (1.0 + 7.0 * q.x));
  spike *= max(1.0 - q.x, 0.0);
  vec3 outer = mix(uOuterColor, uBoostColor, uBoost * 0.6);
  vec3 c = outer * 0.20 * (1.0 - smoothstep(0.60, 0.64, r));
  c += outer * 0.25 * (1.0 - smoothstep(0.40, 0.43, r));
  c += uMidColor * 0.6 * (1.0 - smoothstep(0.235, 0.255, r));
  c += uCoreColor * 1.5 * (1.0 - smoothstep(0.13, 0.15, r));
  c += uMidColor * spike * (0.25 + 0.75 * uBoost);
  outColor = vec4(c * (0.3 + 0.7 * uThrottle), 0.0);
}
