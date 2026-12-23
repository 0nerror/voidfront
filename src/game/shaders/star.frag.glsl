precision highp float;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec2 vP;
in vec3 vTint;
in float vHero;
in float vPx;
void main() {
  float r = length(vP);
  float a;
  if (vHero > 0.5) {
    // Inked four-point sparkle: concave astroid plus a round core
    vec2 q = abs(vP);
    float astroid = pow(q.x, 0.5) + pow(q.y, 0.5);
    float aa = 3.0 / vPx;
    a = 1.0 - smoothstep(0.92 - aa, 0.92 + aa, astroid);
    a = max(a, 1.0 - smoothstep(0.17 - aa, 0.17 + aa, r));
    a = max(a, 0.16 * (1.0 - smoothstep(0.42 - aa, 0.42 + aa, r)));
  } else {
    a = 1.0 - smoothstep(0.35, 0.95, r);
  }
  outColor = vec4(vTint * a, 0.0);
  outInk = vec4(0.0);
}
