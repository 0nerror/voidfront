in vec4 aStar;   // direction xyz, size
in vec4 aTint;   // rgb, hero flag
uniform vec2 uResolution;
uniform float uPixelScale;
uniform float uTime;
out vec2 vP;
out vec3 vTint;
out float vHero;
out float vPx;
void main() {
  vP = position.xy * 2.0;
  vHero = aTint.a;
  vec4 c = projectionMatrix * vec4(mat3(viewMatrix) * aStar.xyz, 1.0);
  float tw = 0.82 + 0.18 * sin(uTime * (1.5 + fract(aStar.w * 13.7) * 3.0) + aStar.x * 90.0);
  float size = max(aStar.w * uPixelScale, 1.0) * mix(1.0, tw, 0.4);
  vPx = size;
  vTint = aTint.rgb * mix(1.0, tw, 0.5);
  c.xy += position.xy * 2.0 * size / uResolution * c.w;
  gl_Position = c.xyww;
}
