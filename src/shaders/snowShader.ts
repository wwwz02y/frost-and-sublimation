export const snowVertexShader = /* glsl */ `
attribute float aSize;
attribute float aLayer;
attribute float aPhase;
attribute float aSpin;
attribute float aOpacity;

uniform float uTime;
uniform float uPixelRatio;
uniform float uHeightFactor;

varying float vLayer;
varying float vPhase;
varying float vSpin;
varying float vOpacity;
varying float vDepthSoft;

void main() {
  vLayer = aLayer;
  vPhase = aPhase;
  vSpin = aSpin;
  vOpacity = aOpacity;

  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = max(1.2, -mvPosition.z);

  vDepthSoft = clamp((dist - 5.0) / 14.0, 0.0, 1.0);

  float pointSize = aSize * uPixelRatio * uHeightFactor * (11.2 / dist);
  float maxPx = aLayer > 1.5 ? 105.0 * uPixelRatio : 22.0 * uPixelRatio;
  gl_PointSize = clamp(pointSize, 1.2 * uPixelRatio, maxPx);

  gl_Position = projectionMatrix * mvPosition;
}
`;

export const snowFragmentShader = /* glsl */ `
precision highp float;

uniform float uTime;

varying float vLayer;
varying float vPhase;
varying float vSpin;
varying float vOpacity;
varying float vDepthSoft;

/**
 * Cinema-lens depth-of-field natural snowfall (soft organic silhouettes, subtle winter moonlight sheen).
 */
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  if (r > 0.5) discard;

  vec3 farSnow = vec3(158.0, 176.0, 198.0) / 255.0;
  vec3 softSnow = vec3(218.0, 228.0, 238.0) / 255.0;

  float alpha = 0.0;
  vec3 col = mix(softSnow, farSnow, vDepthSoft * 0.72);

  if (vLayer > 1.5) {
    // Creamy 35mm lens out-of-focus foreground snow bokeh
    float puff = smoothstep(0.49, 0.06, r) * 0.52 + exp(-r * r * 5.8) * 0.48;
    alpha = puff * vOpacity * 0.72;
    col = mix(farSnow, softSnow, 0.68);
  } else if (vLayer > 0.5) {
    // Soft natural winter snowflake with gentle breathing moonlight twinkle
    float rot = vPhase * 6.2831 + uTime * vSpin;
    float c = cos(rot);
    float s = sin(rot);
    vec2 rp = mat2(c, -s, s, c) * p;
    float ang = atan(rp.y, rp.x);
    float wobble = 1.0 + 0.07 * cos(ang * 6.0 + vPhase * 9.0) + 0.04 * sin(ang * 5.0);
    float rr = length(rp) * wobble;
    float core = exp(-rr * rr * 15.0);
    float halo = smoothstep(0.48, 0.12, rr) * 0.48;
    float glint = 0.82 + 0.18 * sin(uTime * 1.4 + vPhase * 12.0);
    alpha = clamp(core * 0.74 + halo * 0.48, 0.0, 1.0) * vOpacity * glint;
    col = mix(farSnow, softSnow, 0.84);
  } else {
    // Distant misty atmospheric snowfall depth
    float mistDot = exp(-r * r * 14.5) * smoothstep(0.5, 0.18, r);
    alpha = mistDot * vOpacity;
    col = farSnow;
  }

  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;
