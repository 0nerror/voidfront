uniform highp sampler2DShadow uShadowMap0;
uniform highp sampler2DShadow uShadowMap1;
uniform mat4 uShadowMatrix0;
uniform mat4 uShadowMatrix1;
uniform vec2 uShadowTexel;   // world-space texel size per cascade
uniform float uShadowStrength;

float vfShadowTap(highp sampler2DShadow map, mat4 m, vec3 worldPos) {
  vec3 p = (m * vec4(worldPos, 1.0)).xyz * 0.5 + 0.5;
  vec2 edge = min(p.xy, 1.0 - p.xy);
  if (min(edge.x, edge.y) < 0.002 || p.z > 0.999) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(map, 0));
  float s = 0.0;
  s += texture(map, vec3(p.xy + texel * vec2(-0.5, -0.5), p.z));
  s += texture(map, vec3(p.xy + texel * vec2( 0.5, -0.5), p.z));
  s += texture(map, vec3(p.xy + texel * vec2(-0.5,  0.5), p.z));
  s += texture(map, vec3(p.xy + texel * vec2( 0.5,  0.5), p.z));
  return smoothstep(0.35, 0.65, s * 0.25); // re-sharpen: inked shadows have edges, not penumbrae
}

/** cascade 0 = fighter detail, 1 = capital ship, anything else = unshadowed */
float vfSunShadow(int cascade, vec3 worldPos, vec3 n) {
  float slope = 1.0 + 2.5 * (1.0 - clamp(dot(n, uSunDir), 0.0, 1.0));
  if (cascade == 0) return mix(1.0, vfShadowTap(uShadowMap0, uShadowMatrix0, worldPos + n * uShadowTexel.x * slope), uShadowStrength);
  if (cascade == 1) return mix(1.0, vfShadowTap(uShadowMap1, uShadowMatrix1, worldPos + n * uShadowTexel.y * slope), uShadowStrength);
  return 1.0;
}
