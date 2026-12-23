precision highp float;
precision highp int;

#include <vf_noise>
#include <vf_ink>
#include <vf_toon>
#include <vf_shadow>

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;

in vec3 vObjPos;
in vec3 vObjNormal;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewNormal;
in float vViewDepth;
flat in int vSurface;
flat in int vInstance;
flat in vec2 vAnchor;

uniform vec3 uRamp[32];     // 8 slots x (deep, mid, lit, highlight), linear RGB
uniform vec4 uSurface[8];   // spec, reflect, emissive, unused
uniform samplerCube uSkyCube;
uniform float uPanelScale;
uniform float uPanelLine;
uniform float uPanelContrast;
uniform float uRimStrength;
uniform float uToneAmount;
uniform float uGlowGain;
uniform int uObjectId;
uniform int uInkClass;
uniform int uCascade;
uniform float uDepthScale; // backdrop geometry reports astronomical depth to the ink pass

const int PATTERN_PLAIN = 0;
const int PATTERN_PANELS = 1;
const int PATTERN_WINDOWS = 2;
const int PATTERN_HAZARD = 3;
const int PATTERN_LOUVERS = 4;
const int PATTERN_VEINS = 5;
const int PATTERN_ROCK = 6;

/** Project onto the dominant axis so panels work on any mesh, UVs or not. Mirrored in X. */
vec2 surfaceCoords(vec3 p, vec3 n) {
  vec3 a = abs(n);
  p.x = abs(p.x);
  if (a.y >= a.x && a.y >= a.z) return p.zx;
  if (a.x >= a.z) return p.zy;
  return p.xy;
}

/** Irregular brick layout. x = signed distance to the nearest seam (m), y = panel hash. */
vec2 panelField(vec2 uv, float scale) {
  float row = floor(uv.y / scale);
  float h = vfHash11(row + 13.7);
  float width = scale * mix(1.3, 3.2, h);
  float x = uv.x + h * 31.0;
  float col = floor(x / width);
  vec2 cell = vec2(col, row);
  vec2 local = vec2(x - col * width, uv.y - row * scale);
  vec2 size = vec2(width, scale);
  float id = vfHash21(cell);
  if (id > 0.42) { // split some plates
    float cut = width * mix(0.3, 0.7, vfHash21(cell + 4.1));
    if (local.x < cut) { size.x = cut; id = fract(id * 7.13); }
    else { local.x -= cut; size.x = width - cut; id = fract(id * 3.71); }
  }
  vec2 e = min(local, size - local);
  return vec2(min(e.x, e.y), id);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);
  int slot = vSurface & 7;
  int pattern = vSurface >> 3;
  vec3 deep = uRamp[slot * 4];
  vec3 mid = uRamp[slot * 4 + 1];
  vec3 lit = uRamp[slot * 4 + 2];
  vec3 high = uRamp[slot * 4 + 3];
  vec4 surf = uSurface[slot];
  vec2 px = gl_FragCoord.xy - vAnchor;

  float ndl = dot(N, uSunDir);
  float shadow = ndl > 0.0 ? vfSunShadow(uCascade, vWorldPos, N) : 1.0;
  float light = mix(min(ndl, 0.0) - 0.02, ndl, shadow);

  // ---- surface pattern -------------------------------------------------------------
  vec2 uv = surfaceCoords(vObjPos, vObjNormal);
  float footprint = max(length(fwidth(vObjPos)), 1e-5);
  float seam = 0.0;
  float bevel = 0.0;
  float tone = 0.0;
  float emissive = surf.z;
  vec3 emissiveColor = lit;
  if (pattern == PATTERN_PANELS) {
    vec2 f = panelField(uv, uPanelScale);
    float fade = 1.0 - smoothstep(uPanelScale * 0.10, uPanelScale * 0.42, footprint);
    float w = max(uPanelLine, footprint * 0.45);
    float strength = clamp(uPanelLine / (footprint * 0.45), 0.35, 1.0);
    seam = (1.0 - smoothstep(w - footprint * 0.5, w + footprint * 0.5, f.x)) * fade * strength;
    bevel = (1.0 - smoothstep(w * 2.4 - footprint * 0.5, w * 2.4 + footprint * 0.5, f.x)) * (1.0 - seam) * fade;
    tone = (f.y - 0.5) * uPanelContrast * fade;
    if (f.y > 0.9) tone -= uPanelContrast * 1.3 * fade;
  } else if (pattern == PATTERN_LOUVERS) {
    float pitch = uPanelScale * 0.17;
    float s = abs(fract(uv.x / pitch) - 0.5) * 2.0;
    float fade = 1.0 - smoothstep(pitch * 0.2, pitch * 0.6, footprint);
    seam = smoothstep(0.42, 0.42 + clamp(footprint / pitch * 2.0, 0.05, 0.5), s) * fade * 0.95;
  } else if (pattern == PATTERN_HAZARD) {
    float pitch = uPanelScale * 0.34;
    float aa = footprint / pitch;
    float s = abs(fract((uv.x + uv.y) / pitch) - 0.5) * 2.0;
    float k = smoothstep(0.5 - aa, 0.5 + aa, s);
    vec3 dark = uRamp[3 * 4];
    deep = mix(deep, dark * 0.5, k); mid = mix(mid, dark, k); lit = mix(lit, dark * 1.4, k); high = mix(high, dark * 1.8, k);
  } else if (pattern == PATTERN_WINDOWS) {
    vec2 cellSize = vec2(uPanelScale * 0.16, uPanelScale * 0.24);
    vec2 c = uv / cellSize;
    vec2 id = floor(c);
    vec2 l = abs(fract(c) - 0.5);
    float aa = clamp(footprint / cellSize.x, 0.02, 0.5);
    float box = (1.0 - smoothstep(0.30 - aa, 0.30 + aa, l.x)) * (1.0 - smoothstep(0.17 - aa, 0.17 + aa, l.y));
    float on = step(0.40, vfHash21(id + 3.0)) * step(0.22, vfHash11(id.y + 9.0));
    float fade = 1.0 - smoothstep(cellSize.x * 0.5, cellSize.x * 1.8, footprint);
    emissiveColor = uRamp[5 * 4 + 2];
    emissive = max(emissive, mix(0.22, box * on, fade) * 2.1);
  } else if (pattern == PATTERN_VEINS) {
    float n = vfFbm(vObjPos / uPanelScale * 0.8, 3);
    float px1 = footprint / uPanelScale;
    float v = 1.0 - smoothstep(0.007, 0.012 + px1 * 0.7, abs(n - 0.5));
    v *= smoothstep(0.50, 0.60, vfNoise(vObjPos / uPanelScale * 0.55 + 5.0)) * clamp(0.02 / (0.012 + px1 * 0.5), 0.25, 1.0);
    vec2 f = panelField(uv, uPanelScale * 2.0);
    seam = (1.0 - smoothstep(uPanelLine, uPanelLine + footprint, f.x)) * 0.8;
    tone = (f.y - 0.5) * uPanelContrast;
    emissiveColor = uRamp[6 * 4 + 2];
    emissive = max(emissive, v * 2.6 * (0.7 + 0.3 * sin(uTime * 1.4 + n * 40.0)));
  } else if (pattern == PATTERN_ROCK) {
    float n = vfFbm(vObjPos / uPanelScale * 2.2, 3);
    light += (n - 0.5) * 0.5;
    float fade = 1.0 - smoothstep(uPanelScale * 0.05, uPanelScale * 0.3, footprint);
    float crack = abs(vfNoise(vObjPos / uPanelScale * 3.1 + n * 2.0) - 0.5);
    seam = (1.0 - smoothstep(0.012, 0.03, crack)) * smoothstep(0.45, 0.62, n) * fade * 0.8;
  }

  light += tone * 0.35;
  vec3 color = vfToonRamp(light, deep, mid, lit, high, px, uToneAmount);
  color *= 1.0 + tone;

  // ---- bevel highlight and inked seam ----------------------------------------------
  float litMask = smoothstep(uBands.x, uBands.y, light);
  color = mix(color, high * mix(uAmbientColor, uSunColor, litMask), bevel * 0.3 * (0.35 + litMask));
  color = mix(color, deep * uAmbientColor * 0.22, seam * 0.88);

  // ---- hard-edged specular ---------------------------------------------------------
  vec3 H = normalize(uSunDir + V);
  float specTerm = pow(max(dot(N, H), 0.0), mix(18.0, 90.0, surf.x)) * step(0.0, ndl) * shadow;
  float spec = vfStep(0.5, specTerm, clamp(fwidth(specTerm), 0.02, 0.25)) * surf.x;
  color = mix(color, high * uSunColor * 1.25, spec * 0.85 * (1.0 - seam));

  // ---- posterised environment reflection (metal and glass) ---------------------------
  if (surf.y > 0.0) {
    vec3 R = reflect(-V, N);
    vec3 sky = textureLod(uSkyCube, R, 3.0).rgb;
    float l = dot(sky, vec3(0.3, 0.55, 0.15));
    float k = 0.3 * vfStep(0.05, l, 0.012) + 0.35 * vfStep(0.16, l, 0.02) + 0.35 * vfStep(0.36, l, 0.03);
    color = mix(color, color * 0.5 + sky * 1.5, k * surf.y);
    if (slot == 5) { // canopy: painted diagonal glints
      float g = R.y * 1.6 + R.x * 0.9;
      float s = vfStep(0.62, g, 0.02) - vfStep(0.80, g, 0.02) + vfStep(0.90, g, 0.02) - vfStep(0.96, g, 0.02);
      color = mix(color, high * 1.1, clamp(s, 0.0, 1.0) * 0.75);
    }
  }

  // ---- coloured counter-light rim ----------------------------------------------------
  float facing = max(dot(N, V), 0.0);
  float fres = 1.0 - facing;
  float back = dot(N, uRimDir);
  float rimTerm = fres * 0.92 + back * 0.30;
  float rim = vfStep(0.80, rimTerm, clamp(fwidth(rimTerm), 0.015, 0.08)) * step(0.0, back);
  color += uRimColor * uRimStrength * rim * (0.12 + lit * 0.80) * (1.0 - seam * 0.7);

  // ---- self-illumination -------------------------------------------------------------
  color = mix(color, emissiveColor * emissive * uGlowGain, clamp(emissive, 0.0, 1.0));

  outColor = vec4(color, 1.0);
  outInk = vfInkData(normalize(vViewNormal) * (gl_FrontFacing ? 1.0 : -1.0), vViewDepth * uDepthScale, uObjectId + vInstance, slot, uInkClass);
}
