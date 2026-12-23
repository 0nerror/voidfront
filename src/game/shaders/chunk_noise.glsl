float vfHash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float vfHash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vfHash31(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec3 vfHash33(vec3 p3) { p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }

float vfNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(vfHash31(i), vfHash31(i + vec3(1, 0, 0)), f.x),
        mix(vfHash31(i + vec3(0, 1, 0)), vfHash31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(vfHash31(i + vec3(0, 0, 1)), vfHash31(i + vec3(1, 0, 1)), f.x),
        mix(vfHash31(i + vec3(0, 1, 1)), vfHash31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

float vfFbm(vec3 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < octaves; i++) {
    sum += amp * vfNoise(p);
    norm += amp;
    p = p * 2.03 + vec3(17.1, 9.2, 5.7);
    amp *= 0.5;
  }
  return sum / norm;
}

/** Nearest Voronoi site offset (xyz) and its hash (w). Gives flat "palette knife" facets. */
vec4 vfVoronoi(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  float best = 8.0;
  vec4 result = vec4(0.0);
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(x, y, z);
    vec3 o = vfHash33(cell + g);
    vec3 r = g + o - f;
    float d = dot(r, r);
    if (d < best) { best = d; result = vec4(r, o.x); }
  }
  return result;
}
