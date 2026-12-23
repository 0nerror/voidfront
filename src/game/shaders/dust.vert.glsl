in vec4 aSeed;
uniform vec3 uVelocity;
uniform float uRadius;
uniform float uStreak;
uniform vec2 uResolution;
uniform float uPixelScale;
out float vA;
out vec2 vP;
void main() {
  // Endless field: each mote wraps inside a cube centred on the camera
  vec3 rel = mod(aSeed.xyz * uRadius * 2.0 - cameraPosition, uRadius * 2.0) - uRadius;
  vec3 w = cameraPosition + rel;
  vec4 a = projectionMatrix * viewMatrix * vec4(w, 1.0);
  vec4 b = projectionMatrix * viewMatrix * vec4(w - uVelocity * uStreak, 1.0);
  float dist = length(rel);
  vA = smoothstep(uRadius, uRadius * 0.6, dist) * smoothstep(3.0, 14.0, dist) * (0.35 + 0.65 * aSeed.w);
  vP = vec2(position.x * 2.0, position.y + 0.5);
  if (a.w < 0.3 || b.w < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 sa = a.xy / a.w * uResolution * 0.5;
  vec2 sb = b.xy / b.w * uResolution * 0.5;
  vec2 dir = sb - sa;
  float len = length(dir);
  dir = len > 0.01 ? dir / len : vec2(1.0, 0.0);
  float px = clamp(110.0 / a.w * 0.6, 0.7, 2.4) * uPixelScale;
  vec2 p = mix(sa - dir * px, sb + dir * px, vP.y) + vec2(-dir.y, dir.x) * position.x * 2.0 * px;
  gl_Position = vec4(p / (uResolution * 0.5) * a.w, a.z, a.w);
}
