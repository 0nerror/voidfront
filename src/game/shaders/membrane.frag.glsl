precision highp float;
#include <vf_noise>
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec2 vUv;
uniform vec3 uColorA, uColorB;
uniform float uTime;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float spin = a + 2.6 * (1.0 - r) * (1.0 - r) * 2.0 - uTime * 0.10;
  vec3 q = vec3(cos(spin) * 2.2, sin(spin) * 2.2, r * 4.6 - uTime * 0.16);
  float n = vfFbm(q, 5);
  float arms = 0.5 + 0.5 * sin(spin * 5.0 + r * 9.0 + n * 7.0);
  float v = n * 0.7 + arms * 0.38 + r * 0.16;
  float tear = vfFbm(vec3(p * 2.4, 3.0 + uTime * 0.05), 4) - r * 0.22; // the wound: missing sectors
  float open = smoothstep(0.29, 0.32, tear);
  float b1 = smoothstep(0.55, 0.57, v), b2 = smoothstep(0.72, 0.74, v), b3 = smoothstep(0.90, 0.92, v);
  vec3 c = uColorB * 0.22 + uColorB * 0.50 * b1 + uColorA * 0.55 * b2 + (uColorA + 0.5) * 0.9 * b3;
  float lip = open * (1.0 - smoothstep(0.32, 0.36, tear));
  c += uColorA * lip * 1.1;
  float eye = 1.0 - smoothstep(0.05, 0.16 + 0.04 * n, r);
  c += vec3(1.0, 0.97, 0.9) * eye * 1.6;
  outColor = vec4(c * open * (1.0 - smoothstep(0.96, 1.0, r)) + vec3(1.0) * eye * 0.2, open * 0.82 * (1.0 - smoothstep(0.96, 1.0, r)));
  outInk = vec4(0.0);
}
