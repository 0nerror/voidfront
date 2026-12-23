/* Hologram ring drawn like lettering: flat colour with its own ink edge. Unit radius = the opening. */
uniform vec3 uColor;
uniform float uTime;
uniform float uFocus;   // 1 next gate, 0 later gate
uniform float uFade;
in vec2 vP;
in float vDepth;
out vec4 outColor;

const float TAU = 6.2831853;

float band(float r, float a, float b, float w) { return smoothstep(a - w, a + w, r) * (1.0 - smoothstep(b - w, b + w, r)); }

void main() {
  float r = length(vP);
  float w = fwidth(r) * 0.75;
  float a = atan(vP.y, vP.x);
  // Six brackets that turn slowly, notched so rotation reads at a distance
  float turn = a + uTime * 0.22 * uFocus;
  float seg = abs(fract(turn / TAU * 6.0) - 0.5) * 2.0;
  float segWidth = fwidth(seg) * 0.75;
  float bracket = 1.0 - smoothstep(0.78 - segWidth, 0.78 + segWidth, seg);
  float thick = mix(0.05, 0.11, uFocus);
  float body = band(r, 1.0, 1.0 + thick, w) * bracket;
  float ink = band(r, 0.975, 1.025 + thick, w) * (1.0 - smoothstep(0.82 - segWidth, 0.82 + segWidth, seg));
  // Chevrons sweeping inward tell the pilot which way is through
  float sweep = fract(uTime * 0.7);
  float inner = mix(1.0, 0.84, sweep);
  float pulse = band(r, inner - 0.012, inner + 0.004, w) * (1.0 - sweep) * uFocus * step(seg, 0.5);
  float light = max(body, pulse);
  float alpha = max(light, ink * 0.85) * uFade;
  if (alpha < 0.004) discard;
  vec3 color = uColor * (1.05 + 0.5 * uFocus) * light;
  outColor = vec4(color * uFade, alpha);
}
