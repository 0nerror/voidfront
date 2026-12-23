precision highp float;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outInk;
in vec3 vN;
in vec3 vWorld;
uniform vec3 uAtmosphere;
uniform vec3 uSunDir;
uniform vec3 uCentre;
uniform float uRadius;
void main() {
  // Impact parameter of the view ray against the planet drives crisp stacked shells
  vec3 V = normalize(vWorld - cameraPosition);
  vec3 oc = uCentre - cameraPosition;
  float b = length(oc - V * dot(oc, V)) / uRadius;
  float day = smoothstep(-0.35, 0.6, dot(normalize(vWorld - uCentre), uSunDir));
  float a = (1.0 - smoothstep(1.012, 1.018, b)) * 0.45
          + (1.0 - smoothstep(1.032, 1.040, b)) * 0.24
          + pow(clamp(1.0 - (b - 1.0) / 0.13, 0.0, 1.0), 2.5) * 0.34;
  outColor = vec4(uAtmosphere * a * day, 0.0);
  outInk = vec4(0.0);
}
