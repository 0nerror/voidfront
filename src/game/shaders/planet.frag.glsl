precision highp float;
precision highp int;
#include <vf_noise>
#include <vf_ink>
#include <vf_toon>
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec3 vObj;
in vec3 vN;
in vec3 vWorld;
in vec3 vViewN;
in float vDepth;
uniform vec3 uColors[4];
uniform vec3 uAtmosphere;
uniform float uSeed;
uniform int uKind;           // 0 gas, 1 rock
uniform float uDepthScale;
uniform vec3 uRingNormal;    // world
uniform vec3 uCentre;
uniform vec2 uRingRadii;     // world, zero when there is no ring

vec3 palette(float t) {
  t = clamp(t, 0.0, 0.999) * 3.0;
  int i = int(t);
  return mix(uColors[i], uColors[i + 1], smoothstep(0.42, 0.58, fract(t)));
}

void main() {
  vec3 N = normalize(vN);
  vec3 o = normalize(vObj);
  vec3 V = normalize(cameraPosition - vWorld);
  float light = dot(N, uSunDir);
  vec3 albedo;
  if (uKind == 0) {
    float lat = o.y;
    vec3 dab = vfVoronoi(o * vec3(9.0, 34.0, 9.0) + uSeed).xyz * vec3(0.05, 0.012, 0.05);
    vec3 p = (o + dab) * vec3(2.2, 9.0, 2.2) + uSeed;
    vec3 w = vec3(vfFbm(p * 1.1, 4), vfFbm(p * 1.1 + 7.0, 4), vfFbm(p * 1.1 + 13.0, 4)) - 0.5;
    float swirl = vfFbm(p + w * vec3(3.4, 1.6, 3.4), 5);
    float bands = 0.5 + 0.5 * sin((lat + (swirl - 0.5) * 0.20) * 17.0 + uSeed);
    float t = bands * 0.62 + swirl * 0.55 - 0.08;
    albedo = palette(t);
    // Storm eye
    vec3 eye = normalize(vec3(-0.45, -0.18, 0.86));
    vec2 e = vec2(dot(o - eye, normalize(cross(vec3(0, 1, 0), eye))), (o.y - eye.y) * 2.1);
    float er = length(e) + (swirl - 0.5) * 0.06;
    float face = step(0.0, dot(o, eye));
    albedo = mix(albedo, uColors[2] * 1.05, face * (1.0 - smoothstep(0.20, 0.205, er)));
    albedo = mix(albedo, uColors[3], face * (1.0 - smoothstep(0.155, 0.16, er)));
    albedo = mix(albedo, uColors[2] * 0.9, face * (1.0 - smoothstep(0.075, 0.08, er + 0.02 * sin(atan(e.y, e.x) * 3.0))));
  } else {
    float h = vfFbm(o * 3.0 + uSeed, 6);
    albedo = palette(h * 1.5 - 0.28);
    for (int i = 0; i < 2; i++) {
      float f = 3.5 + float(i) * 4.5;
      vec4 v = vfVoronoi(o * f + uSeed);
      float r = length(v.xyz) / (0.18 + 0.28 * v.w);
      float bowl = 1.0 - smoothstep(0.92, 1.0, r);
      float wall = dot(normalize(v.xyz + 1e-4), uSunDir);
      light += bowl * smoothstep(0.35, 1.0, r) * wall * -0.38;
      albedo *= 1.0 - bowl * 0.14;
    }
  }

  // Ring shadow falls across the cloud tops
  if (uRingRadii.y > 0.0) {
    float denom = dot(uSunDir, uRingNormal);
    float t = dot(uCentre - vWorld, uRingNormal) / (abs(denom) < 1e-3 ? 1e-3 : denom);
    float rr = length(vWorld + uSunDir * t - uCentre);
    float inRing = step(0.0, t) * smoothstep(uRingRadii.x, uRingRadii.x * 1.01, rr) * (1.0 - smoothstep(uRingRadii.y * 0.99, uRingRadii.y, rr));
    light = mix(light, min(light, 0.0), inRing * 0.9);
  }

  vec2 c = gl_FragCoord.xy;
  vec3 deep = mix(albedo * 0.10, uAmbientColor * 0.055, 0.6);
  vec3 col = vfToonRamp(light * 0.92 + 0.02, deep, albedo * 0.42, albedo * 0.95, mix(albedo, vec3(1.0), 0.25), c, 0.55);
  float fres = 1.0 - max(dot(N, V), 0.0);
  float dayside = smoothstep(-0.25, 0.35, light);
  col += uAtmosphere * (vfStep(0.62, fres, 0.03) * 0.16 + vfStep(0.80, fres, 0.03) * 0.30) * (0.12 + dayside);
  outColor = vec4(col, 1.0);
  outInk = vfInkData(normalize(vViewN), vDepth * uDepthScale, 28, uKind, 1);
}
