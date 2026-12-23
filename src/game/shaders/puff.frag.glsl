precision highp float;
precision highp int;
/*
 * Opaque, depth-writing cloud puffs. Because they are solid they land in the ink buffer, so
 * a fireball gets the same hand-inked contour as a ship, and overlapping puffs intersect
 * like drawn cumulus. Puffs die by being eaten away, never by fading.
 */
#include <vf_noise>
#include <vf_ink>
#include <vf_toon>
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec2 vP;
in vec3 vView;
flat in float vRadius;
flat in vec4 vState;
uniform mat4 projectionMatrix;

vec3 fireRamp(float h) {
  vec3 c = vec3(0.045, 0.030, 0.085);
  c = mix(c, vec3(0.17, 0.045, 0.15), smoothstep(0.10, 0.13, h));
  c = mix(c, vec3(0.62, 0.035, 0.07), smoothstep(0.26, 0.29, h));
  c = mix(c, vec3(1.45, 0.20, 0.02), smoothstep(0.42, 0.45, h));
  c = mix(c, vec3(1.9, 0.75, 0.06), smoothstep(0.60, 0.63, h));
  return mix(c, vec3(2.4, 2.0, 1.15), smoothstep(0.80, 0.83, h));
}

void main() {
  float age = vState.x, seed = vState.y, heat = vState.z;
  vec2 p = vP * 1.25;
  float a = atan(p.y, p.x);
  float lumps = vfFbm(vec3(cos(a) * 1.7, sin(a) * 1.7, seed * 9.0 + age * 0.8), 3);
  float edge = 0.74 + (lumps - 0.5) * 0.62;
  float r = length(p) / edge;
  if (r > 1.0) discard;
  float z = sqrt(1.0 - r * r);
  vec3 n = normalize(vec3(p / edge, z + 0.15));
  float tex = vfFbm(vec3(p * 2.1, seed * 5.0 + age * 1.6), 4);
  if (tex + (1.0 - r) * 0.28 < age * age * 0.95) discard;   // eaten away

  vec3 L = normalize(mat3(viewMatrix) * uSunDir);
  float light = dot(n, L) + (tex - 0.5) * 0.9;
  vec2 c = gl_FragCoord.xy;
  vec3 col;
  if (vState.w < 0.5) {
    float h = heat * 1.18 - r * 0.24 + (tex - 0.5) * 0.85 + z * 0.12;
    vec3 smoke = vfToonRamp(light, vec3(0.03, 0.02, 0.07), vec3(0.11, 0.07, 0.17), vec3(0.30, 0.21, 0.33), vec3(0.5, 0.38, 0.45), c, 0.8);
    col = mix(smoke, fireRamp(h), smoothstep(0.24, 0.30, h));
  } else if (vState.w < 1.5) {
    col = vfToonRamp(light, vec3(0.05, 0.04, 0.12), vec3(0.18, 0.15, 0.30), vec3(0.42, 0.36, 0.50), vec3(0.66, 0.58, 0.66), c, 0.8);
  } else {
    col = vfToonRamp(light, vec3(0.16, 0.18, 0.42), vec3(0.38, 0.45, 0.72), vec3(0.82, 0.86, 0.95), vec3(1.0), c, 0.6);
    col = mix(col, vec3(2.4, 1.3, 0.35), smoothstep(0.45, 0.55, heat - r * 0.3));
  }
  float depth = -vView.z - z * vRadius * 0.8;
  vec4 clip = projectionMatrix * vec4(vView.xy, -max(depth, 0.3), 1.0);
  gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  outColor = vec4(col, 1.0);
  outInk = vfInkData(n, max(depth, 0.3), 30, 0, 2);
}
