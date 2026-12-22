export const postProcessVertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const postProcessFragmentShader = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D tScene;
uniform vec2 uResolution;
uniform float uTime;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 extractHighlight(vec3 col) {
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  // Restrained cinema-lens threshold: only the crispest frost glints & fracture edges breathe softly
  float knee = smoothstep(0.66, 0.96, luma);
  return col * knee;
}

/**
 * 35mm Cinema Lens Finishing Pass:
 * - Selective radial + subtle horizontal anamorphic optical bloom on highlights only
 * - Nordic Blue-Hour subtle S-curve filmic color grading (never pure black #000000 or pure white #FFFFFF)
 * - Restraint optical corner vignette + delicate organic 35mm film grain unifying sky, ice, and snow
 */
void main() {
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  vec3 base = texture2D(tScene, vUv).rgb;

  // 1. 8-tap wide golden-angle optical highlight bloom + subtle anamorphic cold lens flare streak
  vec3 bloom = vec3(0.0);
  float bloomRadius = 11.5;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float a = fi * 2.3999632 + 0.4;
    float r = sqrt((fi + 0.5) / 8.0) * bloomRadius;
    vec2 off = vec2(cos(a), sin(a)) * r * texel;
    bloom += extractHighlight(texture2D(tScene, clamp(vUv + off, 0.002, 0.998)).rgb);
  }
  bloom /= 8.0;

  // Whisper-subtle horizontal anamorphic lens bloom on peak fracture glints & crystal highlights
  vec3 anamorphic = (
    extractHighlight(texture2D(tScene, clamp(vUv + vec2(texel.x * 14.0, 0.0), 0.002, 0.998)).rgb) +
    extractHighlight(texture2D(tScene, clamp(vUv - vec2(texel.x * 14.0, 0.0), 0.002, 0.998)).rgb) +
    extractHighlight(texture2D(tScene, clamp(vUv + vec2(texel.x * 28.0, 0.0), 0.002, 0.998)).rgb) * 0.55 +
    extractHighlight(texture2D(tScene, clamp(vUv - vec2(texel.x * 28.0, 0.0), 0.002, 0.998)).rgb) * 0.55
  ) / 3.1;

  vec3 col = base + bloom * vec3(0.16, 0.18, 0.21) + anamorphic * vec3(0.05, 0.06, 0.08);

  // 2. Subtle Nordic Blue-Hour filmic S-curve contrast (preserves rich #1B2330 shadow floor & silky highlights)
  vec3 contrasted = col * col * (3.0 - 2.0 * col);
  col = mix(col, contrasted, 0.24);

  // Micro-split toning: cool deep slate shadows + crisp silver-alabaster highlights
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 shadowTint = vec3(0.96, 0.99, 1.04);
  vec3 highTint   = vec3(1.01, 1.01, 1.00);
  col *= mix(shadowTint, highTint, smoothstep(0.18, 0.78, luma));

  // 3. Soft 35mm optical lens vignette (frames composition gracefully without crushing to black)
  vec2 vigUv = (vUv - 0.5) * vec2(1.08, 1.0);
  float vig = smoothstep(0.42, 1.18, length(vigUv));
  vec3 minShadowFloor = vec3(21.0, 28.0, 40.0) / 255.0; // Strictly above pure black
  col = mix(col, max(col * 0.74, minShadowFloor), vig * 0.42);

  // 4. Delicate 35mm organic monochrome film grain (eliminates digital/CG sterility)
  float grainSeed = fract(uTime * 19.37);
  float grain = (hash12(gl_FragCoord.xy + grainSeed * 127.0) + hash12(gl_FragCoord.xy * 0.5 - grainSeed * 73.0) - 1.0) * 0.0125;
  col += grain;

  // Enforce strict natural overcast bounds (zero pure #000000 black, zero pure #FFFFFF white)
  col = clamp(col, minShadowFloor * 0.92, vec3(0.935, 0.955, 0.975));
  gl_FragColor = vec4(col, 1.0);
}
`;
