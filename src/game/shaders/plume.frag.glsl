precision highp float;
#include <vf_noise>
layout(location = 0) out vec4 outColor;
in vec3 vN;
in vec3 vWorld;
in float vT;
in float vAng;
flat in float vShell;
flat in float vSeed;
uniform vec3 uCoreColor, uMidColor, uOuterColor, uBoostColor;
uniform float uThrottle, uBoost, uTime;
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float facing = abs(dot(normalize(vN), V));
  vec3 q = vec3(cos(vAng) * 1.6, sin(vAng) * 1.6, vT * 6.0 - uTime * (9.0 + 9.0 * uBoost)) + vSeed;
  float n = vfFbm(q, 3);
  if (vShell > 1.5) { // haze shell writes only the heat channel; the grade pass bends the image with it
    outColor = vec4(0.0, 0.0, 0.0, facing * facing * (1.0 - vT) * (0.35 + n) * 0.5 * uThrottle);
    return;
  }
  float d = pow(facing, 1.3) * (1.0 - vT * 0.78) + (n - 0.5) * (0.35 + vT * 0.9);
  d *= smoothstep(0.0, 0.03, vT) * (1.0 - smoothstep(0.86, 1.0, vT));
  float shocks = pow(0.5 + 0.5 * cos(vT * (24.0 - 8.0 * uBoost)), 5.0) * (1.0 - vT);
  vec3 outer = mix(uOuterColor, uBoostColor, uBoost * 0.65);
  vec3 c;
  if (vShell < 0.5) {
    c = outer * 0.60 * smoothstep(0.20, 0.23, d) + uMidColor * 0.55 * smoothstep(0.46, 0.49, d);
  } else {
    d += shocks * 0.30;
    c = uMidColor * 0.85 * smoothstep(0.22, 0.25, d) + uCoreColor * 1.7 * smoothstep(0.50, 0.53, d);
  }
  outColor = vec4(c * (0.35 + 0.65 * uThrottle + 0.4 * uBoost), 0.0);
}
