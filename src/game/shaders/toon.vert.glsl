in float aSlot;

uniform vec2 uResolution;

out vec3 vObjPos;
out vec3 vObjNormal;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewNormal;
out float vViewDepth;
flat out int vSurface;
flat out int vInstance;
flat out vec2 vAnchor;

void main() {
  mat4 model = modelMatrix;
  vInstance = 0;
  vObjPos = position;
  #ifdef USE_INSTANCING
    model = modelMatrix * instanceMatrix;
    vInstance = gl_InstanceID;
    vObjPos += instanceMatrix[3].xyz * 0.37;
  #endif
  vObjNormal = normal;
  vec4 world = model * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vWorldNormal = normalize(mat3(model) * normal);
  vViewNormal = normalize(mat3(viewMatrix) * vWorldNormal);
  vec4 view = viewMatrix * world;
  vViewDepth = -view.z;
  vSurface = int(aSlot + 0.5);
  // Screen-tone is anchored to the object, so dots travel with the ship and do not swim.
  vec4 c = projectionMatrix * viewMatrix * vec4(model[3].xyz, 1.0);
  vAnchor = c.w > 0.5 ? c.xy / c.w * 0.5 * uResolution : vec2(0.0);
  gl_Position = projectionMatrix * view;
}
