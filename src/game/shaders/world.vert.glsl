out vec3 vObj;
out vec3 vN;
out vec3 vWorld;
out vec3 vViewN;
out float vDepth;
out vec2 vUv;
void main() {
  vUv = uv;
  vObj = position;
  vN = normalize(mat3(modelMatrix) * normal);
  vViewN = normalize(mat3(viewMatrix) * vN);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 v = viewMatrix * w;
  vDepth = -v.z;
  gl_Position = projectionMatrix * v;
}
