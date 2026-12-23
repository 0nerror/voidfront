in vec4 aBurst;   // world position, radius
in vec4 aInfo;    // age 0..1, seed, kind (0 star flash, 1 energy ring, 2 glow), intensity
in vec3 aAxis;    // ring plane normal
in vec3 aTint;
out vec2 vP;
flat out vec4 vInfo;
flat out vec3 vTint;
void main() {
  vP = position.xy * 2.0;
  vInfo = aInfo;
  vTint = aTint;
  vec4 v;
  if (aInfo.z > 0.5 && aInfo.z < 1.5) {
    vec3 up = abs(aAxis.y) < 0.95 ? vec3(0, 1, 0) : vec3(1, 0, 0);
    vec3 r = normalize(cross(up, aAxis));
    vec3 u = cross(aAxis, r);
    v = viewMatrix * vec4(aBurst.xyz + (r * vP.x + u * vP.y) * aBurst.w, 1.0);
  } else {
    v = viewMatrix * vec4(aBurst.xyz, 1.0);
    v.xyz += normalize(-v.xyz) * min(aBurst.w * 0.35, -v.z * 0.5);
    v.xy += vP * aBurst.w;
  }
  gl_Position = projectionMatrix * v;
}
