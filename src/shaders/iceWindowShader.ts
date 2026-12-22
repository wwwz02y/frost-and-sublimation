import { GLSL_ICE_SHARED } from './glslIceNoise';

export const iceWindowVertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const iceWindowFragmentShader = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform sampler2D tBackground;
uniform vec2 uResolution;
uniform float uTime;
uniform float uFrostProgress;
uniform float uIceSeed;
uniform vec2 uCursor;

uniform float uImpactActive;
uniform vec2 uImpactUv;
uniform float uStrikeAge;
uniform float uWaveTime;
uniform float uFrostAtShatter;

${GLSL_ICE_SHARED}

/**
 * Multi-scale frozen air-bubble clusters trapped inside deep natural glacial lake ice.
 */
float trappedIceBubbles(vec2 p, float scale, float pocketMask) {
  vec2 g = p * scale;
  vec2 n = floor(g);
  vec2 f = fract(g);
  float b = 0.0;

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 cell = vec2(float(i), float(j));
      vec2 o = hash22(n + cell);
      vec2 r = cell + (0.14 + 0.72 * o) - f;
      float d2 = dot(r, r);
      float k = mix(36.0, 128.0, o.y * o.y);
      float exists = smoothstep(0.64 - pocketMask * 0.34, 0.97, o.x);
      b = max(b, exp(-d2 * k) * exists);
    }
  }
  return b;
}

/**
 * Brittle, angular, sculptural Thick-Ice Shear Cleavage Field (ZERO spiderweb, ZERO wavy lightning).
 * Returns vec3(sharpCleavage, internalWallPlane, milkyStressFog)
 */
vec3 evaluateBrittleIceFaults(
  vec2 uv,
  vec2 impactUv,
  float aspect,
  float seed,
  float reach
) {
  vec2 dVec = (uv - impactUv) * vec2(aspect, 1.0);
  float r = length(dVec);
  if (r > reach + 0.28) return vec3(0.0);

  vec2 sp = dVec + vec2(seed * 1.43, seed * 2.87);

  vec2 kink = vec2(
    valueNoise(sp * 8.5 + vec2(1.7, 5.3)) - 0.5,
    valueNoise(sp * 8.5 + vec2(6.9, 2.1)) - 0.5
  );
  vec2 microChip = vec2(
    valueNoise(sp * 32.0) - 0.5,
    valueNoise(sp * 32.0 + 9.4) - 0.5
  );

  vec2 fracturedD = dVec + kink * (0.014 + r * 0.11) + microChip * (0.005 + r * 0.016);
  float ang = atan(fracturedD.y, fracturedD.x);

  float faultSharp = 0.0;
  float faultFog = 0.0;

  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float baseA = fi * 0.8976 + sin(fi * 2.31 + seed * 4.1) * 0.34 + seed * 1.7;
    float deflect = (valueNoise(vec2(fi * 3.7, r * 3.2 + seed)) - 0.5) * 0.24 * smoothstep(0.04, 0.28, r);
    float dAng = abs(atan(sin(ang - baseA + deflect), cos(ang - baseA + deflect)));

    float distToFault = dAng * (r + 0.018);
    float branchReach = reach * (0.68 + 0.42 * fract(sin(fi * 17.3 + seed * 11.1) * 43758.5));
    float env = smoothstep(branchReach + 0.06, branchReach * 0.14, r);

    float thickness = mix(0.0042, 0.0012, clamp(r / max(branchReach, 0.05), 0.0, 1.0))
                    * (0.72 + 0.55 * valueNoise(sp * 24.0 + fi * 5.0));

    float seam = (1.0 - smoothstep(0.0, thickness, distToFault)) * env;
    float flank = exp(-distToFault * 38.0) * env;

    faultSharp = max(faultSharp, seam);
    faultFog = max(faultFog, flank * (0.45 + 0.55 * valueNoise(sp * 14.0 + fi)));
  }

  float secReach = reach * 0.56;
  if (r < secReach + 0.08) {
    for (int j = 0; j < 5; j++) {
      float fj = float(j);
      float originAngle = fj * 1.2566 + seed * 2.3;
      vec2 originPt = vec2(cos(originAngle), sin(originAngle)) * (0.04 + 0.09 * fract(fj * 0.618 + seed));
      vec2 subD = dVec - originPt + kink * 0.024;
      float subDirA = originAngle + (mod(fj, 2.0) < 0.5 ? 0.72 : -0.78);
      vec2 dirV = vec2(cos(subDirA), sin(subDirA));
      float along = dot(subD, dirV);
      if (along > 0.0 && along < secReach) {
        float perpDist = abs(subD.x * (-dirV.y) + subD.y * dirV.x);
        float subEnv = smoothstep(secReach, 0.02, along) * smoothstep(0.0, 0.018, along);
        float subSeam = (1.0 - smoothstep(0.0, 0.0024, perpDist)) * subEnv * 0.82;
        faultSharp = max(faultSharp, subSeam);
        faultFog = max(faultFog, exp(-perpDist * 45.0) * subEnv * 0.48);
      }
    }
  }

  float coreNoise = fbm3(sp * 16.0);
  float crushedCore = smoothstep(0.052 + coreNoise * 0.038, 0.006, r) * smoothstep(0.0, 0.03, reach);

  float internalWall = clamp(faultFog * 0.68 + crushedCore * 0.78, 0.0, 1.0);
  float milkyStress = clamp(crushedCore * 0.88 + faultFog * 0.62, 0.0, 1.0);

  return vec3(faultSharp, internalWall, milkyStress);
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 uv = clamp(vUv, 0.0, 1.0);

  float activeFrost = uImpactActive > 0.5 ? uFrostAtShatter : uFrostProgress;
  if (activeFrost <= 0.0005) {
    discard;
  }

  // 1. Edge-to-center ice sheet coverage (exact sync with GPU snow burst)
  vec2 cov = evaluateIceCoverage(uv, aspect, uIceSeed, activeFrost);
  float freezeField = cov.x;
  float iceMask = cov.y;

  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec2 sp = p + vec2(uIceSeed * 3.71, uIceSeed * 1.93);
  vec2 cursorShift = (uCursor - 0.5) * vec2(0.022, 0.018);

  // Smooth organic domain warp + 100% Cartesian curling frost ferns (ZERO radial tunnel / hair streaks!)
  vec2 warp = vec2(
    fbm3(sp * 2.0 + vec2(4.2, 1.7)),
    fbm3(sp * 2.0 + vec2(9.1, 6.3))
  );
  float frostLace = organicFrostFerns(sp * 3.6);
  float fineFrost = organicFrostFerns(sp * 8.4 + vec2(7.1, 13.5));

  // Soft feathery hoarfrost fringe reaching slightly ahead of the solid translucent slab
  float featheryFringe = smoothstep(-0.22, 0.14, freezeField + (frostLace - 0.45) * 0.25)
                       * smoothstep(0.0, 0.05, activeFrost);
  float totalIceCoverage = max(iceMask, featheryFringe * (0.35 + 0.65 * max(frostLace, fineFrost)));

  if (totalIceCoverage < 0.004) {
    discard;
  }

  // 2. Sculptural Organic Shockwave Dissolution Front (zero clipped solid-white band!)
  float dissolveAlpha = 1.0;
  float breakingEdgeRim = 0.0;
  float waveStressMist = 0.0;
  float waveRipple = 0.0;
  vec2 waveDir = vec2(0.0);

  if (uImpactActive > 0.5 && uWaveTime > 0.0) {
    float swDist = evaluateShockwaveDist(uv, uImpactUv, aspect, uIceSeed);
    float waveR = shockwaveRadius(uWaveTime);
    float signedFront = swDist - waveR;

    // Organic crystalline crumbling boundary (cloudy + lacy breakup, zero radial comb!)
    float crumbleNoise = (fbm3(sp * 9.5 + warp * 1.5) * 0.6 + fineFrost * 0.4 - 0.48) * 0.11;
    float crumbleField = signedFront + crumbleNoise;

    dissolveAlpha = smoothstep(-0.045, 0.055, crumbleField);
    if (dissolveAlpha < 0.005) {
      discard;
    }

    // Restrained delicate backlit breaking ice rim (subtle translucent sparkle, NEVER solid white clip!)
    breakingEdgeRim = exp(-pow((crumbleField - 0.015) * 28.0, 2.0)) * (0.45 + 0.55 * fineFrost);
    waveStressMist = exp(-pow((signedFront - 0.05) * 12.0, 2.0)) * 0.36;

    vec2 toPt = (uv - uImpactUv) * vec2(aspect, 1.0);
    waveDir = toPt / max(length(toPt), 0.0001);
    waveRipple = exp(-pow((signedFront - 0.038) * 18.0, 2.0)) * 0.01;
  }

  // 3. High-Contrast Deep Dark-Glacial Ice Composition (80% velvety dark translucent pools + 20% frost lace!)
  float thickClouds = fbm4(sp * 2.8 + warp * 1.25);

  // Concentrate hoarfrost lace organically near edges & corners while keeping center deeply translucent!
  vec2 eDist = min(uv, 1.0 - uv) * 2.0;
  float borderFactor = clamp(1.0 - min(eDist.x, eDist.y) * 1.05, 0.0, 1.0);
  float cornerPool = clamp(length((uv - 0.5) * 1.44) - 0.42, 0.0, 1.0);
  float edgeFrostZone = clamp(borderFactor * 0.55 + cornerPool * 0.72, 0.0, 1.0);
  // Localized natural frost-fern clusters (sparse & sculptural — never uniform wallpaper!)
  float frostClusterMask = smoothstep(0.36, 0.78, thickClouds * 0.62 + edgeFrostZone * 0.58);

  // Two parallax depths of natural trapped air bubbles (responding smoothly to cursor parallax)
  vec2 viewPara = (uv - 0.5) * vec2(aspect, 1.0) + cursorShift * 8.0;
  float bubblePocket = smoothstep(0.42, 0.84, thickClouds + edgeFrostZone * 0.18);
  float bubblesNear = trappedIceBubbles(sp + viewPara * 0.011 + warp * 0.1, 24.0, bubblePocket);
  vec2 deepP = (sp + viewPara * 0.028 - warp * 0.09) * 15.0;
  float deepAirStrata = smoothstep(0.40, 0.82, valueNoise(deepP) * valueNoise(deepP * 1.85 + 4.7)) * bubblePocket;

  // Delicate shimmer only along the actively growing frost frontier during FREEZING
  float freezeFront = exp(-pow((freezeField - 0.04) * 9.0, 2.0))
                    * max(frostLace, fineFrost)
                    * smoothstep(0.02, 0.10, activeFrost)
                    * (1.0 - smoothstep(0.90, 1.0, activeFrost));

  // 4. Brittle Angular Shear Cracks + 3D Oblique Depth Cliff Wall
  float faultSharp = 0.0;
  float faultCliffWall = 0.0;
  float stressWhite = 0.0;
  vec2 crackRefract = vec2(0.0);

  if (uImpactActive > 0.5) {
    float hitStopReach = smoothstep(0.0, 0.06, uStrikeAge) * 0.68;
    float waveReach = uWaveTime > 0.0 ? shockwaveRadius(uWaveTime) + 0.36 : 0.0;
    float crackReach = max(hitStopReach, waveReach);

    vec3 surfF = evaluateBrittleIceFaults(uv, uImpactUv, aspect, uIceSeed, crackReach);
    vec2 strikeDir = normalize((uv - uImpactUv) * vec2(aspect, 1.0) + vec2(0.0001));
    vec2 depthShift = (strikeDir * 0.0072 + viewPara * 0.004) / vec2(aspect, 1.0);
    vec3 deepF = evaluateBrittleIceFaults(uv - depthShift, uImpactUv, aspect, uIceSeed, crackReach);

    faultSharp = surfF.x;
    faultCliffWall = max(deepF.x * 0.72, surfF.y * 0.45);
    stressWhite = max(surfF.z, deepF.z * 0.72);
    crackRefract = (surfF.x - deepF.x) * strikeDir * 0.01;
  }

  // 5. Subsurface Milky Diffusion (clearer in dark glacial pools, cloudier inside milky frost pockets)
  float eps = 0.015;
  float hL = fbm3((sp - vec2(eps, 0.0)) * 4.2 + warp);
  float hR = fbm3((sp + vec2(eps, 0.0)) * 4.2 + warp);
  float hD = fbm3((sp - vec2(0.0, eps)) * 4.2 + warp);
  float hU = fbm3((sp + vec2(0.0, eps)) * 4.2 + warp);
  vec2 slope = vec2(hL - hR, hD - hU) * 1.9;

  vec2 sampleUv = clamp(uv + slope * 0.015 * iceMask + crackRefract + waveDir * waveRipple, 0.003, 0.997);

  float localCloudiness = clamp(thickClouds * 0.5 + frostClusterMask * 0.5, 0.0, 1.0);
  float blurRadius = 0.0045 + iceMask * (0.0055 + localCloudiness * 0.013);

  vec3 bgLinear = vec3(0.0);
  float wSum = 0.0;
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float a = fi * 2.3999632 + thickClouds * 6.2831;
    float rad = sqrt((fi + 0.5) / 9.0) * blurRadius;
    vec2 off = vec2(cos(a) / aspect, sin(a)) * rad;
    float w = 1.0 - 0.32 * (fi / 9.0);
    bgLinear += srgbToLinear(texture2D(tBackground, clamp(sampleUv + off, 0.002, 0.998)).rgb) * w;
    wSum += w;
  }
  bgLinear /= wSum;

  // 6. Luxury Nordic Baikal Dark-Glacial Ice Palette & Directional Moonlight Sculpting
  vec3 deepGlacial   = srgbToLinear(vec3(24.0, 34.0, 49.0) / 255.0);   // Velvety dark-glacial lake ice
  vec3 midMilkyIce   = srgbToLinear(vec3(66.0, 86.0, 108.0) / 255.0);  // Subtle cool milky subsurface ice
  vec3 silverFrost   = srgbToLinear(vec3(176.0, 192.0, 209.0) / 255.0);// Refined matte hoarfrost lace
  vec3 moonHighlight = srgbToLinear(vec3(222.0, 232.0, 242.0) / 255.0);// Restrained silver moonlight glint

  // Directional Nordic moonlight from upper-left shifting subtly with cursor
  vec3 surfN = normalize(vec3(slope * 2.2 + crackRefract * 30.0, 1.0));
  vec3 moonDir = normalize(vec3(-0.46 + (uCursor.x - 0.5) * 0.28, 0.58 - (uCursor.y - 0.5) * 0.22, 0.67));
  vec3 viewDir = normalize(vec3(-p * 0.32, 1.0));
  vec3 halfDir = normalize(moonDir + viewDir);

  float skyLightPool = exp(-length((p - vec2(-0.30 * aspect, 0.26)) * vec2(0.74, 0.94)) * 1.15);
  float diffuseIce = clamp(dot(surfN, moonDir) * 0.52 + 0.48, 0.0, 1.0);
  float crystalSheen = pow(max(dot(surfN, halfDir), 0.0), 30.0) * (frostLace * 0.6 + fineFrost * 0.5) * frostClusterMask;

  // 80% calm deep translucent dark-glacial ice body, gently modulated by moonlight scatter
  float milkyWeight = clamp(0.24 + thickClouds * 0.26 + edgeFrostZone * 0.28, 0.0, 0.72);
  vec3 bodyColor = mix(deepGlacial, midMilkyIce, 0.16 + thickClouds * 0.34 + skyLightPool * 0.36);
  vec3 iceCol = mix(bgLinear * (0.88 + 0.24 * skyLightPool), bodyColor, milkyWeight * 0.56 * iceMask);

  // Soft subsurface skylight glow peeking through the darker center ice
  iceCol += midMilkyIce * skyLightPool * (1.0 - edgeFrostZone * 0.55) * (0.35 + 0.65 * thickClouds) * 0.14 * iceMask;

  // 20% hyper-detailed sparse lacy frost-fern veins & edge hoarfrost (dramatic texture contrast!)
  float laceWeight = clamp(
    (pow(frostLace, 1.8) * 0.58 + pow(fineFrost, 2.0) * 0.38) * frostClusterMask +
    edgeFrostZone * 0.16 * thickClouds +
    freezeFront * 0.45,
    0.0,
    0.72
  );
  iceCol = mix(iceCol, silverFrost, laceWeight * (0.28 + 0.26 * diffuseIce));

  // Trapped 3D parallax milky air bubbles & subtle deep frozen air strata
  iceCol = mix(iceCol, silverFrost, clamp(bubblesNear * 0.44 + deepAirStrata * 0.20, 0.0, 0.52) * iceMask);

  // Subtle moonlight rim catchlight along frost edges
  iceCol += moonHighlight * (crystalSheen * 0.18 + freezeFront * 0.14) * iceMask;

  // 7. Brittle Shear Faults, 3D Internal Fracture Cliffs & Restrained Backlit Shatter Rim
  float cliffShadow = clamp(faultCliffWall * 0.32 - faultSharp * 0.24, 0.0, 0.26);
  iceCol *= (1.0 - cliffShadow);

  // Soft cloudy stress whitening around impact & wave crest (controlled — NEVER opaque white blob!)
  float totalStress = clamp(stressWhite * 0.52 + waveStressMist * 0.55, 0.0, 0.68);
  iceCol = mix(iceCol, silverFrost, totalStress * 0.48);

  // Delicate crisp moonlight catchlight on fracture seams & breaking edge (silky translucent, zero clip!)
  iceCol += moonHighlight * (
    faultCliffWall * 0.20 +
    faultSharp * 0.52 +
    breakingEdgeRim * 0.28
  );

  // Subtle dark depth framing toward outer corners
  float frameDepth = smoothstep(0.82, 1.62, length((uv - 0.5) * 2.0));
  iceCol = mix(iceCol, deepGlacial * 0.72, frameDepth * 0.30 * iceMask);

  // Soft linear highlight rolloff so fracture intersections NEVER blow out into solid white blobs!
  iceCol = iceCol / (1.0 + iceCol * 0.38);

  vec3 srgb = linearToSrgb(iceCol);
  float finalAlpha = clamp(totalIceCoverage * dissolveAlpha, 0.0, 1.0);
  gl_FragColor = vec4(srgb, finalAlpha);
}
`;
