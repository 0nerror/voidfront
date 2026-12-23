precision highp float;
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D tMap;    // smaller, already-blurred level
uniform sampler2D tBase;   // this level
uniform vec2 uTexel;
uniform float uMix;
void main() {
  vec3 c = vec3(0.0);
  c += texture(tMap, vUv + vec2(-2, 0) * uTexel).rgb + texture(tMap, vUv + vec2(2, 0) * uTexel).rgb;
  c += texture(tMap, vUv + vec2(0, -2) * uTexel).rgb + texture(tMap, vUv + vec2(0, 2) * uTexel).rgb;
  c += 2.0 * (texture(tMap, vUv + vec2(-1, 1) * uTexel).rgb + texture(tMap, vUv + vec2(1, 1) * uTexel).rgb);
  c += 2.0 * (texture(tMap, vUv + vec2(-1, -1) * uTexel).rgb + texture(tMap, vUv + vec2(1, -1) * uTexel).rgb);
  outColor = vec4(mix(texture(tBase, vUv).rgb, c / 12.0, uMix), 1.0);
}
