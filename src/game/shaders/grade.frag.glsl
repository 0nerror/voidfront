precision highp float;
#include <vf_noise>
/* Final print: heat bend, glow, tone curve, saturation, vignette, speed lines, paper. */
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tBloom;
uniform vec2 uResolution;
uniform float uPixelScale;
uniform float uTime;
uniform float uBloom;
uniform float uExposure;
uniform float uSaturation;
uniform float uSpeedLines;
uniform float uPaper;
uniform float uMisprint;

vec3 shoulder(vec3 c) {
  float over = max(max(c.r, max(c.g, c.b)) - 1.0, 0.0);
  c += over * 0.13;                       // hot colours bleed to paper white, as print does
  const float k = 0.72;
  vec3 hi = k + (1.0 - k) * tanh((c - k) / (1.0 - k));
  return mix(c, hi, step(k, c));
}

void main() {
  vec2 uv = vUv;
  float heat = texture(tColor, uv).a;
  if (heat > 0.002) {
    vec3 q = vec3(uv * uResolution / (15.0 * uPixelScale), uTime * 7.0);
    uv += (vec2(vfNoise(q), vfNoise(q + 40.0)) - 0.5) * min(heat, 0.6) * 11.0 * uPixelScale / uResolution;
  }
  vec2 c2 = vUv - 0.5;
  vec2 off = c2 * dot(c2, c2) * uMisprint * 7.0 * uPixelScale / uResolution.y;
  vec3 col;
  col.r = texture(tColor, uv + off).r;
  col.g = texture(tColor, uv).g;
  col.b = texture(tColor, uv - off).b;
  col += texture(tBloom, uv).rgb * uBloom;

  if (uSpeedLines > 0.001) {
    vec2 p = c2 * vec2(uResolution.x / uResolution.y, 1.0);
    float r = length(p);
    float a = atan(p.y, p.x) / 6.2831853;
    float s = a * 190.0;
    float h = vfHash21(vec2(floor(s), floor(uTime * 22.0)));
    float w = abs(fract(s) - 0.5);
    float start = mix(0.42, 0.95, fract(h * 17.0));
    float line = step(0.72, h) * (1.0 - smoothstep(0.10, 0.30, w)) * smoothstep(start, start + 0.35, r);
    col = mix(col, vec3(0.95, 0.97, 1.1), line * uSpeedLines * 0.55);
  }

  col *= uExposure;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(l), col, uSaturation), 0.0);
  col = shoulder(col);
  float vig = smoothstep(1.15, 0.35, length(c2 * vec2(1.05, 1.25)));
  col = mix(col * vec3(0.42, 0.38, 0.62), col, vig);
  vec3 srgb = mix(col * 12.92, 1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  float grain = vfHash21(floor(gl_FragCoord.xy / max(uPixelScale, 1.0))) - 0.5;
  float fibre = vfNoise(vec3(gl_FragCoord.xy / (3.0 * uPixelScale) * vec2(1.0, 0.35), 2.0)) - 0.5;
  srgb += (grain * 0.028 + fibre * 0.030) * uPaper;
  outColor = vec4(srgb, 1.0);
}
