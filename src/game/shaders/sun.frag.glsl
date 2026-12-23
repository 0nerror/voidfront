precision highp float;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec2 vUv;
uniform vec3 uColor;
uniform vec3 uHalo;
uniform float uTime;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float disc = 1.0 - smoothstep(0.108, 0.114, r);
  float rays = 0.5 + 0.5 * sin(a * 14.0 + sin(a * 5.0 + uTime * 0.12) * 2.0);
  float edge = 0.19 + 0.09 * smoothstep(0.35, 0.75, rays);
  float corona = 1.0 - smoothstep(edge, edge + 0.008, r);
  float ring1 = 1.0 - smoothstep(0.42, 0.43, r);
  float ring2 = 1.0 - smoothstep(0.66, 0.68, r);
  float soft = pow(max(1.0 - r, 0.0), 3.0);
  vec2 q = abs(p);
  float spike = max(0.0, 1.0 - q.x * 1.05) * (1.0 - smoothstep(0.0, 0.013 * (1.0 - q.x), q.y));
  vec3 c = uColor * disc * 4.0 + uColor * corona * 0.85 + uHalo * (ring1 * 0.16 + ring2 * 0.08 + soft * 0.5) + uColor * spike * 0.7;
  outColor = vec4(c, 0.0);
  outInk = vec4(0.0);
}
