precision highp float;
#include <vf_noise>
/*
 * Baked once per environment into a cubemap. Cut-paper cloud banks painted back to front:
 * scalloped edges from inverted Worley noise, three flat tones, a rim facing the core.
 * Contrast is deliberately highest near the core and quiet elsewhere, so ships stay legible.
 */
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform int uFace;
uniform float uSeed;
uniform float uDensity;
uniform vec3 uVoid, uDeep, uBody, uWarm, uBright, uCool;
uniform vec3 uCore;

vec3 faceDir(int face, vec2 p) {
  if (face == 0) return vec3(1.0, -p.y, -p.x);
  if (face == 1) return vec3(-1.0, -p.y, p.x);
  if (face == 2) return vec3(p.x, 1.0, p.y);
  if (face == 3) return vec3(p.x, -1.0, -p.y);
  if (face == 4) return vec3(p.x, -p.y, 1.0);
  return vec3(-p.x, -p.y, -1.0);
}

/** Inverted Worley: rounded lobes. This is what makes edges scallop like drawn cumulus. */
float lobes(vec3 p) { return 1.0 - clamp(length(vfVoronoi(p).xyz), 0.0, 1.0); }

float cloud(vec3 q) {
  vec3 w = vec3(vfFbm(q * 0.9 + 3.1, 3), vfFbm(q * 0.9 + 11.7, 3), vfFbm(q * 0.9 + 23.9, 3)) - 0.5;
  vec3 p = q + w * 0.85;
  float mass = vfFbm(p, 3);
  float puff = lobes(p * 1.9) * 0.62 + lobes(p * 4.3 + 4.0) * 0.27 + lobes(p * 9.5 + 9.0) * 0.11;
  return mass * 0.50 + puff * 0.50;
}

void main() {
  vec3 d = normalize(faceDir(uFace, vUv * 2.0 - 1.0));
  vec3 core = normalize(uCore);
  float toCore = dot(d, core);
  vec3 axis = normalize(cross(core, vec3(0.45, 0.25, 1.0)));
  float wobble = (vfFbm(d * 1.4 + uSeed, 3) - 0.5) * 0.75;
  float lane = dot(d, axis) + wobble;
  float river = exp(-lane * lane * 6.5);
  float glow = smoothstep(0.35, 1.0, toCore);
  float energy = clamp(river * (0.30 + 0.45 * glow) + glow * glow * 0.42, 0.0, 1.0);
  float hue = vfFbm(d * 1.1 + uSeed * 3.3, 3) + toCore * 0.10;
  vec3 family = mix(uCool, uBody, smoothstep(0.40, 0.56, hue));
  vec3 hot = mix(family, uWarm, smoothstep(0.42, 0.80, energy));

  // Luminous wash behind everything: smooth, so the eye has somewhere to rest
  float wash = vfFbm(d * 1.9 + uSeed * 1.7 + wobble, 4);
  vec3 col = mix(uVoid, uDeep, clamp(energy * 1.25 + (wash - 0.42) * 0.7, 0.0, 1.0));
  col += family * 0.20 * smoothstep(0.15, 0.7, energy + (wash - 0.5) * 0.5);
  float sunward = max(toCore, 0.0);
  col += mix(uBody, uWarm, 0.55) * 0.62 * pow(sunward, 5.0) * (0.45 + wash);
  col += uWarm * 0.85 * pow(sunward, 14.0);
  col += uBright * 1.1 * pow(sunward, 48.0);

  // Cloud banks, far to near. Each is a flat cut-out: hard scalloped edge, three tones.
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float near = fi / 4.0;
    float scale = 0.78 + fi * 0.30;
    float dabF = 34.0 + fi * 8.0;
    vec3 dab = vfVoronoi(d * dabF + fi * 7.7 + uSeed).xyz / dabF;
    vec3 q = (d + dab * 0.14) * scale + vec3(fi * 5.3 + uSeed, fi * 2.1, -fi * 3.7);
    float n = cloud(q);
    float toward = cloud(q + normalize(core - d * 0.4) * 0.13 * scale);
    float field = n + energy * 0.20 + (uDensity - 1.0) * 0.12;
    float cut = 0.628 + 0.010 * fi;
    float bank = smoothstep(cut, cut + 0.004, field);
    float litSide = (n - toward) * 4.6 + 0.40 - (field - cut) * 0.6;
    float t1 = smoothstep(0.30, 0.34, litSide);
    float t2 = smoothstep(0.56, 0.60, litSide);

    // Banks in front of the core are translucent with its colour, never black
    float haze = smoothstep(0.25, 1.0, toCore);
    vec3 shade = mix(mix(uDeep, family, 0.12) * 0.62, uVoid * 0.9, near);
    shade = mix(shade, mix(uBody, uWarm, 0.35) * mix(0.40, 0.13, near), haze * 0.9);
    vec3 half_ = mix(shade, hot * 0.42, mix(0.62, 0.30, near) * (0.35 + 0.65 * smoothstep(0.1, 0.6, energy)));
    vec3 lit = mix(half_, mix(hot, uBright, 0.35 * smoothstep(0.75, 1.0, energy)), mix(0.66, 0.36, near) * smoothstep(0.05, 0.65, energy));
    vec3 c = mix(mix(shade, half_, t1), lit, t2);
    float rim = bank * (1.0 - smoothstep(cut + 0.004, cut + 0.009, field));
    c = mix(c, mix(hot, uBright, 0.6 * energy), rim * smoothstep(0.18, 0.75, energy) * t2 * 0.55);
    float presence = smoothstep(0.02, 0.30, energy + 0.17 - 0.02 * fi);
    presence *= 1.0 - mix(0.55, 0.88, near) * smoothstep(0.88, 0.985, toCore); // the light source burns through
    col = mix(col, c, bank * presence);
  }

  // Fine dry-brush grain along the river, barely there
  float brush = vfFbm(d * vec3(6.0, 34.0, 10.0) + uSeed, 3);
  col *= 0.95 + 0.10 * smoothstep(0.42, 0.58, brush);
  outColor = vec4(max(col, 0.0), 1.0);
}
