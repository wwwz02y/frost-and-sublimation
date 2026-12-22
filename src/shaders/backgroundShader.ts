export const backgroundVertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const backgroundFragmentShader = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uCursor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbmSky(vec2 p) {
  float s = 0.0;
  float a = 0.55;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    s += a * valueNoise(p);
    p = r * p * 2.02 + vec2(11.3, 19.7);
    a *= 0.48;
  }
  return s;
}

/**
 * Cinema-grade Nordic Blue-Hour Outdoor Winter Atmosphere:
 * - Anchored in #1B2330 -> #283648 natural winter overcast light (zero pure black/white).
 * - Adds off-center directional winter moonlight atmospheric scattering, soft volumetric snow-mist
 *   cloud strata, and subtle parallax light response for genuine photographic depth.
 */
void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);

  // Core Nordic winter ambient anchors (#1B2330 deep horizon -> #283648 overcast glow -> soft silver sky mist)
  vec3 deepTwilight = vec3(24.0, 32.0, 45.0) / 255.0;  // Rich velvet winter shadow (just around #1B2330)
  vec3 coreSlate    = vec3(32.0, 44.0, 60.0) / 255.0;  // Mid winter dusk
  vec3 overcastGlow = vec3(44.0, 59.0, 79.0) / 255.0;  // Soft overcast winter light (#283648+ luminous mist)
  vec3 moonHaze     = vec3(74.0, 94.0, 118.0) / 255.0; // Diffused cold winter moonlight through snow clouds

  // Directional upper-left winter moonlight sky source (responds delicately to cursor parallax)
  vec2 moonPos = vec2(-0.34 * aspect, 0.34) + (uCursor - 0.5) * vec2(0.08, 0.05);
  float moonDist = length((p - moonPos) * vec2(0.75, 1.05));
  float moonScatter = exp(-moonDist * moonDist * 1.45);
  float broadSky = exp(-length((p - vec2(-0.12 * aspect, 0.25)) * vec2(0.55, 0.82)) * 1.1);

  // Sculpted volumetric snow-cloud veil & distant winter alpine mist bands
  vec2 mistUv = p * vec2(1.15, 1.65) + vec2(uTime * 0.018, -uTime * 0.006);
  float cloudA = fbmSky(mistUv);
  float cloudB = fbmSky(mistUv * 2.1 - vec2(uTime * 0.012, 3.7));
  float volumetricMist = smoothstep(0.28, 0.82, cloudA * 0.65 + cloudB * 0.35);

  // Soft diagonal overcast light shaft filtering down through falling snow
  vec2 shaftCoord = mat2(0.86, 0.51, -0.51, 0.86) * (p - moonPos);
  float lightShaft = exp(-shaftCoord.x * shaftCoord.x * 3.2) * smoothstep(-0.8, 0.6, shaftCoord.y) * (0.45 + 0.55 * cloudB);

  // Compose atmospheric depth layers
  vec3 col = mix(deepTwilight, coreSlate, clamp(broadSky * 0.88 + vUv.y * 0.25, 0.0, 1.0));
  col = mix(col, overcastGlow, clamp(moonScatter * 0.72 + volumetricMist * 0.38, 0.0, 1.0));
  col += (moonHaze - overcastGlow) * (moonScatter * (0.42 + 0.35 * volumetricMist) + lightShaft * 0.26);

  // Subtle lower-horizon deep winter mist grounding
  float lowerMist = exp(-pow((vUv.y - 0.06) * 4.5, 2.0)) * (0.35 + 0.65 * cloudA);
  col = mix(col, overcastGlow * 0.96, lowerMist * 0.22);

  // Gentle optical falloff toward corners (never pure black)
  float vig = smoothstep(0.75, 1.65, length((vUv - 0.5) * 2.0));
  col = mix(col, deepTwilight * 0.88, vig * 0.42);

  float dither = (hash12(gl_FragCoord.xy + fract(uTime) * 17.0) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(col + dither, deepTwilight * 0.84, vec3(0.92)), 1.0);
}
`;
