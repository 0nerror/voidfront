in float aShell;            // 0 outer sheath, 1 inner core, 2 heat haze
uniform float uThrottle;
uniform float uBoost;
uniform float uLength;
uniform float uRadius;
uniform float uTime;
out vec3 vN;
out vec3 vWorld;
out float vT;
out float vAng;
flat out float vShell;
flat out float vSeed;
void main() {
  // position: unit tube, xy on the circle, z in [0,1] along the exhaust
  float t = position.z;
  vShell = aShell;
  vSeed = float(gl_InstanceID) * 3.7;
  vT = t;
  vAng = atan(position.y, position.x);
  float flick = 1.0 + 0.05 * sin(uTime * 47.0 + vSeed) + 0.04 * sin(uTime * 31.0 + vSeed * 2.0);
  float len = uLength * mix(0.16, 1.0, uThrottle) * (1.0 + uBoost * 1.15) * flick;
  float profile = mix(1.0, 0.0, pow(t, 1.35)) * (1.0 + 0.42 * sin(min(t * 5.0, 3.14159)));
  float rad = uRadius * (1.0 + uBoost * 0.30) * profile;
  if (aShell > 1.5) { len *= 1.5; rad = uRadius * (1.0 + t * 1.6); }
  else if (aShell > 0.5) { len *= 0.62; rad *= 0.58; }
  vec3 p = vec3(position.xy * rad, t * len);
  mat4 m = modelMatrix * instanceMatrix;
  vN = normalize(mat3(m) * vec3(position.xy, 0.12));
  vec4 w = m * vec4(p, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
