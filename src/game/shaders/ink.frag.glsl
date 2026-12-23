precision highp float;
precision highp int;
/*
 * Two kinds of line, as an inker would draw them:
 *   contour - bold, sits OUTSIDE the nearer surface; width set by the object's ink class
 *   crease  - fine, on normal and material breaks inside a form; fades with distance
 * Depth comparisons use 1/z. It is linear in screen space across any plane, so a hull seen
 * at a grazing angle produces no false edges.
 */
#include <vf_ink>

layout(location = 0) out vec4 outColor;
in vec2 vUv;

uniform sampler2D tColor;
uniform sampler2D tInk;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uPixelScale;
uniform float uThickness;
uniform vec4 uContourWidth;   // px at 1080p per ink class
uniform vec4 uCreaseWidth;
uniform vec4 uCreaseFade;     // metres at which creases are half gone
uniform vec4 uContourFade;    // metres at which contours have thinned to the minimum
uniform vec3 uInkColor;
uniform float uInkOnly;

const int DIRS = 12;

int inkClassOf(vec4 d) { return int(d.a + 0.5) & 3; }
int partOf(vec4 d) { return (int(d.a + 0.5) >> 2) & 15; }
int objectOf(vec4 d) { return int(d.a + 0.5) >> 6; }

float contourPx(vec4 s) {
  int c = inkClassOf(s);
  float fade = clamp(uContourFade[c] / max(s.b, 1.0), 0.42, 1.0);
  return uContourWidth[c] * uThickness * uPixelScale * fade;
}

void main() {
  vec4 color = texture(tColor, vUv);
  gl_FragDepth = texture(tDepth, vUv).r;
  vec4 centre = texture(tInk, vUv);
  float wc = 1.0 / max(centre.b, 0.01);
  float ink = 0.0;

  float maxR = max(uContourWidth.y, max(uContourWidth.z, uContourWidth.w)) * uThickness * uPixelScale;
  for (int i = 0; i < DIRS / 2; i++) {
    float a = (float(i) + 0.25) * 6.2831853 / float(DIRS);
    vec2 dir = vec2(cos(a), sin(a));
    for (int r = 1; r <= 3; r++) {
      float radius = maxR * float(r) / 3.0;
      vec2 o = dir * radius * uTexel;
      vec4 p = texture(tInk, vUv + o);
      vec4 q = texture(tInk, vUv - o);
      float wp = 1.0 / max(p.b, 0.01);
      float wq = 1.0 / max(q.b, 0.01);
      float bend = (wp + wq - 2.0 * wc) / wc;
      vec4 near = wp > wq ? p : q;
      float wn = max(wp, wq);
      int cls = inkClassOf(near);
      if (cls == 0) continue;
      float jump = (wn - wc) / wc;
      bool other = objectOf(near) != objectOf(centre) || inkClassOf(centre) != cls;
      float hit = other ? smoothstep(0.0015, 0.006, jump) : smoothstep(0.02, 0.05, min(bend, jump));
      float w = contourPx(near);
      float cover = 1.0 - smoothstep(w - 0.75, w + 0.35, radius);
      ink = max(ink, hit * cover);
    }
  }

  int cc = inkClassOf(centre);
  if (cc > 0) {
    float r = max(uCreaseWidth[cc] * uThickness * uPixelScale, 0.5);
    vec2 ox = vec2(uTexel.x * r, 0.0);
    vec2 oy = vec2(0.0, uTexel.y * r);
    vec4 l = texture(tInk, vUv - ox), rr = texture(tInk, vUv + ox);
    vec4 d = texture(tInk, vUv - oy), u = texture(tInk, vUv + oy);
    vec3 n = vfOctDecode(centre.rg);
    float bendN = 0.0;
    float part = 0.0;
    #define VF_TAP(S) if (objectOf(S) == objectOf(centre) && inkClassOf(S) == cc) { \
      bendN = max(bendN, 1.0 - dot(n, vfOctDecode(S.rg))); \
      part = max(part, partOf(S) != partOf(centre) ? 1.0 : 0.0); }
    VF_TAP(l) VF_TAP(rr) VF_TAP(d) VF_TAP(u)
    float crease = max(smoothstep(0.16, 0.42, bendN) * 0.8, part * 0.85);
    crease *= 1.0 - smoothstep(uCreaseFade[cc] * 0.4, uCreaseFade[cc] * 1.6, centre.b);
    ink = max(ink, crease);
  }

  vec3 base = mix(color.rgb, vec3(0.92, 0.88, 0.80), uInkOnly);
  outColor = vec4(mix(base, uInkColor, clamp(ink, 0.0, 1.0)), 0.0);
}
