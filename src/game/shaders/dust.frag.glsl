precision highp float;
layout(location = 0) out vec4 outColor;
in float vA;
in vec2 vP;
uniform vec3 uColor;
void main() {
  float a = (1.0 - smoothstep(0.4, 1.0, abs(vP.x))) * vA;
  outColor = vec4(uColor * a * 0.55, 0.0);
}
