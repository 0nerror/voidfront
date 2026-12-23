precision highp float;
#include <vf_noise>
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec3 vWorld;
uniform vec3 uColorA, uColorB, uSunDir, uSunColor, uCentre;
uniform vec2 uRadii;
uniform float uPlanetRadius;
uniform float uSeed;
void main() {
  float r = length(vWorld - uCentre);
  float t = (r - uRadii.x) / (uRadii.y - uRadii.x);
  if (t < 0.0 || t > 1.0) discard;
  float n = vfNoise(vec3(t * 17.0, uSeed, 0.0)) * 0.5 + vfNoise(vec3(t * 61.0, uSeed, 4.0)) * 0.3 + vfNoise(vec3(t * 190.0, uSeed, 7.0)) * 0.2;
  float a = 0.16 + smoothstep(0.34, 0.40, n) * 0.30 + smoothstep(0.54, 0.58, n) * 0.34;
  a *= 1.0 - (1.0 - smoothstep(0.016, 0.020, abs(t - 0.62)));
  a *= smoothstep(0.0, 0.02, t) * (1.0 - smoothstep(0.97, 1.0, t)) * mix(1.0, 0.55, t);
  vec3 c = mix(uColorA, uColorB, smoothstep(0.40, 0.60, vfNoise(vec3(t * 6.0, uSeed, 9.0))));
  // Planet's shadow across the ring
  vec3 rel = vWorld - uCentre;
  float along = dot(rel, uSunDir);
  float off = length(rel - uSunDir * along);
  float dark = along < 0.0 ? 1.0 - smoothstep(uPlanetRadius * 0.99, uPlanetRadius * 1.01, off) : 0.0;
  c *= mix(uSunColor * 0.85, vec3(0.05, 0.05, 0.13), dark);
  outColor = vec4(c * a, a);   // premultiplied
  outInk = vec4(0.0);
}
