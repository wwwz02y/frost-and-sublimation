/**
 * Shared GLSL noise, organic swirling ice-fern dendrites (zero polar/radial comb artifacts!),
 * crystal coverage field, and organically perturbed shockwave field.
 */
export const GLSL_ICE_SHARED = /* glsl */ `
vec3 linearToSrgb(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  return mix(
    clamped * 12.92,
    1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055,
    step(vec3(0.0031308), clamped)
  );
}

vec3 srgbToLinear(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  return mix(
    clamped / 12.92,
    pow((clamped + 0.055) / 1.055, vec3(2.4)),
    step(vec3(0.04045), clamped)
  );
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

/**
 * Quintic C2-continuous value noise (silky smooth, zero grid artifacts).
 */
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 FBM_ROT = mat2(0.80, 0.60, -0.60, 0.80);
const mat2 FROST_ROT60 = mat2(0.50, 0.866025, -0.866025, 0.50);

float fbm3(vec2 p) {
  float sum = 0.0;
  float amp = 0.56;
  for (int i = 0; i < 3; i++) {
    sum += amp * valueNoise(p);
    p = FBM_ROT * p * 2.04 + vec2(13.7, 29.3);
    amp *= 0.48;
  }
  return sum;
}

float fbm4(vec2 p) {
  float sum = 0.0;
  float amp = 0.54;
  for (int i = 0; i < 4; i++) {
    sum += amp * valueNoise(p);
    p = FBM_ROT * p * 2.05 + vec2(17.1, 31.7);
    amp *= 0.49;
  }
  return sum;
}

/**
 * Truly organic, curl-warped lacy frost fern filaments (100% Cartesian — zero radial pinches or hair-comb streaks).
 * Produces natural curling macro hoarfrost veins with delicate 60-degree crystal branching.
 */
float organicFrostFerns(vec2 p) {
  // Two-level organic swirling domain warp for natural curling frost fronds
  vec2 q = vec2(
    fbm3(p * 0.85 + vec2(1.7, 9.2)),
    fbm3(p * 0.85 + vec2(8.3, 2.8))
  );
  vec2 r = vec2(
    fbm3(p * 1.35 + q * 1.4 + vec2(5.1, 3.4)),
    fbm3(p * 1.35 + q * 1.4 + vec2(2.6, 7.9))
  );

  vec2 pA = p + r * 0.95;
  vec2 pB = FROST_ROT60 * p + r * 0.85 + vec2(11.4, 6.7);

  float sum = 0.0;
  float amp = 0.52;
  float w = 1.0;

  for (int i = 0; i < 4; i++) {
    float v1 = valueNoise(pA) * 2.0 - 1.0;
    float v2 = valueNoise(pB) * 2.0 - 1.0;
    // Crisp lacy frost filaments concentrated along smooth zero-crossings
    float n1 = 1.0 - sqrt(v1 * v1 + 0.008);
    float n2 = 1.0 - sqrt(v2 * v2 + 0.008);
    float ridge = pow(max(n1, n2 * 0.88), 3.0);
    sum += ridge * amp * w;
    w = clamp(0.35 + ridge * 0.9, 0.0, 1.2);
    pA = FBM_ROT * pA * 2.08 + vec2(13.1, 7.4);
    pB = FBM_ROT * pB * 2.08 + vec2(4.9, 19.3);
    amp *= 0.48;
  }
  return clamp(sum * 1.35, 0.0, 1.0);
}

/**
 * Shared edge-to-center natural ice coverage mask (returns vec2(freezeField, iceMask)).
 */
vec2 evaluateIceCoverage(vec2 uv, float aspect, float seed, float frostProgress) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec2 sp = p + vec2(seed * 3.71, seed * 1.93);

  vec2 edgeVec = min(uv, 1.0 - uv) * 2.0;
  float rectEdge = min(edgeVec.x, edgeVec.y);
  float radialFromEdge = clamp(1.0 - length((uv - vec2(0.53, 0.47)) * vec2(1.16, 1.12)) * 1.38, 0.0, 1.0);
  float windowDist = mix(rectEdge, radialFromEdge, 0.62);

  vec2 warp = vec2(
    fbm3(sp * 2.1 + vec2(3.1, 7.4)),
    fbm3(sp * 2.1 + vec2(8.9, 2.3))
  );
  float organicPlume = fbm3(sp * 3.9 + warp * 1.45) * 0.7
                     + (1.0 - abs(valueNoise(sp * 9.2 + warp * 1.8) * 2.0 - 1.0)) * 0.3;

  float reach = frostProgress * 1.62;
  float freezeField = reach - windowDist - (1.0 - organicPlume) * 0.56;

  float iceMask = smoothstep(-0.08, 0.25, freezeField) * smoothstep(0.0, 0.04, frostProgress);
  iceMask = mix(iceMask, 1.0, smoothstep(0.92, 1.0, frostProgress));
  return vec2(freezeField, iceMask);
}

/**
 * Shared organically perturbed shockwave distance field from the strike point.
 */
float evaluateShockwaveDist(vec2 uv, vec2 impactUv, float aspect, float seed) {
  vec2 delta = (uv - impactUv) * vec2(aspect, 1.0);
  float rawDist = length(delta);

  vec2 sp = (uv - 0.5) * vec2(aspect, 1.0) + vec2(seed * 2.13, seed * 4.17);
  float ang = atan(delta.y, delta.x);
  float crystalLobes = (sin(ang * 5.0 + seed * 3.1) * 0.5 + sin(ang * 3.0 - seed * 1.7) * 0.5) * 0.042;
  float warpA = fbm3(sp * 4.0);
  float warpB = valueNoise(sp * 10.8 + warpA * 2.1);

  float perturbScale = smoothstep(0.0, 0.14, rawDist);
  float perturb = ((warpA - 0.5) * 0.19 + (warpB - 0.5) * 0.065 + crystalLobes) * perturbScale;

  return max(0.0, rawDist + perturb);
}

float shockwaveRadius(float waveTime) {
  return waveTime <= 0.0 ? 0.0 : 2.58 * pow(waveTime, 0.85);
}

float shockwaveArrivalTime(float dist) {
  return dist <= 0.0 ? 0.0 : pow(dist / 2.58, 1.0 / 0.85);
}
`;
