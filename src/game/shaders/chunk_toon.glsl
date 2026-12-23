uniform float uTime;
uniform vec2 uResolution;
uniform float uPixelScale;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uRimDir;
uniform vec3 uRimColor;
uniform vec3 uBands;        // shadow|mid, mid|lit, lit|highlight thresholds on N.L
uniform float uHalftone;    // width of the screen-tone transition, 0 disables

/** Anti-aliased hard step. */
float vfStep(float edge, float x, float aa) { return smoothstep(edge - aa, edge + aa, x); }

/** 45 degree Ben-Day screen: 1 at dot centres, 0 between them. */
float vfScreenTone(vec2 px, float cell) {
  vec2 p = mat2(0.7071, -0.7071, 0.7071, 0.7071) * px / cell;
  return clamp(1.0 - length(fract(p) - 0.5) * 1.42, 0.0, 1.0);
}

/**
 * Quantise a lighting term into four painted tones. The halftone perturbs the *threshold*,
 * so dots grow and shrink through the transition the way printed screen-tone does.
 */
vec3 vfToonRamp(float light, vec3 deep, vec3 mid, vec3 lit, vec3 high, vec2 px, float toneAmount) {
  float cell = 5.5 * uPixelScale;
  float spread = uHalftone * toneAmount;
  float aa = clamp(fwidth(light), 0.004, 0.06);
  float toned = light - (vfScreenTone(px, cell) - 0.5) * spread;
  float toneAa = aa + spread * 0.9 / cell;
  float b0 = vfStep(uBands.x, toned, toneAa);
  float b1 = vfStep(uBands.y, toned, toneAa);
  float b2 = vfStep(uBands.z, light, aa);
  vec3 c = deep * uAmbientColor;
  c *= mix(0.5, 1.0, vfStep(uBands.x - 0.42, light, aa)); // spotted blacks
  c = mix(c, mid * mix(uAmbientColor, uSunColor, 0.45), b0);
  c = mix(c, lit * uSunColor, b1);
  return mix(c, high * uSunColor, b2);
}
