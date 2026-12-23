precision highp float;
#include <vf_noise>
layout(location = 0) out vec4 outColor;
in vec2 vP;
flat in vec4 vInfo;
flat in vec3 vTint;
void main() {
  float age = vInfo.x, seed = vInfo.y;
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  vec3 c = vec3(0.0);
  if (vInfo.z < 0.5) {
    // Comic impact star: jagged, unequal points
    float k = 13.0;
    float s = a / 6.2831853 * k;
    float id = floor(s);
    float f = abs(fract(s) - 0.5) * 2.0;
    float reach = mix(0.45, 1.0, vfHash21(vec2(mod(id, k), seed)));
    float edge = mix(reach, 0.24, pow(f, 0.55)) * (1.0 - age * 0.35);
    float aa = fwidth(r) * 1.2 + 0.004;
    c = vTint * 1.3 * (1.0 - smoothstep(edge - aa, edge + aa, r));
    c += vec3(2.0, 1.8, 1.4) * (1.0 - smoothstep(edge * 0.62 - aa, edge * 0.62 + aa, r));
    c *= 1.0 - smoothstep(0.55, 1.0, age);
  } else if (vInfo.z < 1.5) {
    float w = mix(0.22, 0.02, age);
    float n = vfFbm(vec3(cos(a) * 3.0, sin(a) * 3.0, seed + age), 3);
    float lead = 0.97;
    float tail = lead - w * (0.5 + n * 1.2);
    float band = smoothstep(tail, tail + 0.012, r) * (1.0 - smoothstep(lead, lead + 0.012, r));
    float hot = smoothstep(lead - w * 0.35, lead - w * 0.35 + 0.01, r) * (1.0 - smoothstep(lead, lead + 0.012, r));
    c = (vTint * 0.9 * band + vec3(1.3) * hot) * (1.0 - age * age) * step(0.18 + age * 0.35, n + 0.12);
  } else {
    float g = pow(max(1.0 - r, 0.0), 2.2);
    c = vTint * g * (1.0 - age);
  }
  outColor = vec4(c * vInfo.w, 0.0);
}
