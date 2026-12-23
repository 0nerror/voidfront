/*
 * Ink data buffer layout (RGBA16F):
 *   rg  octahedral view-space normal
 *   b   linear view depth
 *   a   packed id: object(0..31) * 64 + part(0..15) * 4 + inkClass(0..3)
 * The packed value stays under 2048, the largest integer range a half float holds exactly.
 */
vec2 vfOctEncode(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 s = vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * s;
}

vec3 vfOctDecode(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  float t = max(-n.z, 0.0);
  n.x += n.x >= 0.0 ? -t : t;
  n.y += n.y >= 0.0 ? -t : t;
  return normalize(n);
}

vec4 vfInkData(vec3 viewNormal, float viewDepth, int object, int part, int inkClass) {
  int id = (object & 31) * 64 + (part & 15) * 4 + (inkClass & 3);
  return vec4(vfOctEncode(viewNormal), min(viewDepth, 60000.0), float(id));
}
