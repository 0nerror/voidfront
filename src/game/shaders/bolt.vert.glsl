in vec4 aHead;   // xyz, radius
in vec4 aDir;    // xyz direction, length
in vec4 aTint;   // rgb, alpha
out vec3 vN;
out vec3 vWorld;
out float vT;
out vec4 vTint;
void main() {
  vec3 f = aDir.xyz;
  vec3 up = abs(f.y) < 0.95 ? vec3(0, 1, 0) : vec3(1, 0, 0);
  vec3 r = normalize(cross(up, f));
  vec3 u = cross(f, r);
  float t = position.z;
  vT = t;
  vTint = aTint;
  float prof = pow(max(sin(3.14159 * pow(t, 0.62)), 0.0), 0.6);
  // Never thinner than about 1.5 px: a bolt you cannot see is a bolt you cannot dodge
  float viewDist = length(cameraPosition - aHead.xyz);
  float radius = max(aHead.w, viewDist * 0.0017);
  vec3 off = (r * position.x + u * position.y) * radius * prof;
  vN = r * position.x + u * position.y;
  vec4 w = modelMatrix * vec4(aHead.xyz + off - f * aDir.w * (1.0 - t), 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
