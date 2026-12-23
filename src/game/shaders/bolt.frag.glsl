precision highp float;
layout(location = 0) out vec4 outColor;
in vec3 vN;
in vec3 vWorld;
in float vT;
in vec4 vTint;
void main() {
  float facing = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
  vec3 c = vTint.rgb * 1.5 * smoothstep(0.10, 0.16, facing);
  c = mix(c, vec3(1.0) + vTint.rgb * 1.8, smoothstep(0.66, 0.74, facing + vT * 0.12));
  outColor = vec4(c * vTint.a, 0.0);
}
