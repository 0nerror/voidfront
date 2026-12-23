precision highp float;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec3 vDir;
uniform samplerCube uSkyCube;
uniform vec3 uTint;
void main() {
  outColor = vec4(texture(uSkyCube, normalize(vDir)).rgb * uTint, 1.0);
  outInk = vec4(0.0, 0.0, 60000.0, 0.0);
}
