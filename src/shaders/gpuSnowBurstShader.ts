import { GLSL_ICE_SHARED } from './glslIceNoise';

/**
 * Cinema-Grade 3-Tier GPU Particle System (single draw call, 0 CPU per-particle updates):
 * - Tier 0 (aTier < 0.5): Large painterly volumetric alpine snow-vapor plumes (gossamer cold fog clouds)
 * - Tier 1 (0.5 < aTier < 1.5): Flowing Curl-Noise snow-powder ribbons with motion-stretch streaks & fleeting crystal glints
 *   (sculpted into cohesive organic wind filaments with negative space — ZERO salt-and-pepper TV static!)
 * - Tier 2 (aTier > 1.5): ~5% crisp 3D depth-of-field fractured ice splinters (near-lens creamy bokeh + sharp mid-plane glints)
 */
export const gpuSnowBurstVertexShader = /* glsl */ `
attribute vec4 aRand;  // x: subtype/size, y: angle/glint, z: life/drag, w: phase/offset
attribute float aTier; // 0.0 = snow-vapor plume, 1.0 = flowing powder ribbon, 2.0 = 5% 3D ice splinter

uniform float uActive;
uniform float uTime;
uniform float uWaveTime;
uniform float uIceSeed;
uniform float uFrostAtShatter;
uniform vec2 uImpactUv;
uniform vec2 uPlaneSize;
uniform float uAspect;
uniform float uPixelRatio;
uniform float uHeightFactor;

varying float vTier;
varying float vAlpha;
varying float vAngle;
varying float vStretch;
varying float vGlint;
varying float vDofBlur;
varying float vShade;

${GLSL_ICE_SHARED}

/**
 * Sweeping divergence-free 3D Curl Noise winter snow-squall wind field.
 */
vec3 curlWind3D(vec3 p, float t) {
  float f1 = 0.42;
  float f2 = 0.94;

  float sx = p.x * f1 + t * 0.26;
  float sy = p.y * f1 - t * 0.19;
  float sz = p.z * f1 + t * 0.16;

  vec3 c1 = vec3(
    cos(sy) * sin(sz) - sin(sx + sz * 0.65) * 0.44,
    cos(sz) * sin(sx) * 0.72 + cos(sx * 0.75 - sy * 0.55) * 0.32,
    cos(sx) * sin(sy) * 0.56
  );

  vec3 c2 = vec3(
    cos(p.y * f2 + t * 0.48) * 0.32,
    sin(p.x * f2 - t * 0.38) * 0.28,
    cos(p.x * f2 + p.y * f2 * 0.7) * 0.22
  );

  // Cohesive graceful alpine wind drifting slightly downward & gently toward viewer so burst blends into incoming sky snow
  vec3 gust = vec3(0.36 + 0.24 * sin(t * 0.28 + p.y * 0.22), -0.18, 0.55);
  return c1 * 1.15 + c2 + gust;
}

void main() {
  vTier = aTier;
  vAlpha = 0.0;
  vAngle = 0.0;
  vStretch = 1.0;
  vGlint = 0.0;
  vDofBlur = 0.0;
  vShade = aRand.y;

  if (uActive < 0.5 || uWaveTime <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  vec2 uv = position.xy;

  // Spawn ONLY where solid ice existed at impact
  vec2 cov = evaluateIceCoverage(uv, uAspect, uIceSeed, uFrostAtShatter);
  if (cov.y < 0.12) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  // Sculpt Tier 1 powder density into cohesive flowing wind-filament wisps (kills TV static!)
  float filamentWeight = 1.0;
  if (aTier > 0.5 && aTier < 1.5) {
    vec2 fp = (uv - 0.5) * vec2(uAspect, 1.0) + vec2(uIceSeed * 1.9, uIceSeed * 3.1);
    float wA = fbm3(fp * 3.4);
    float ribbon = fbm3(fp * 5.8 + vec2(wA * 2.2, -wA * 1.6));
    // Keep dense flowing streams while thinning out negative-space gaps organically
    filamentWeight = smoothstep(0.24, 0.74, ribbon);
    if (filamentWeight < 0.14 && aRand.x < 0.78) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }
  }

  // Synchronized shockwave arrival
  float swDist = evaluateShockwaveDist(uv, uImpactUv, uAspect, uIceSeed);
  float tArrive = shockwaveArrivalTime(swDist) - 0.012 + (aRand.w - 0.5) * 0.025;
  float age = uWaveTime - tArrive;
  if (age <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  vec3 pos = vec3(
    (uv.x - 0.5) * uPlaneSize.x,
    (uv.y - 0.5) * uPlaneSize.y,
    position.z
  );

  vec2 impactWorld = vec2(
    (uImpactUv.x - 0.5) * uPlaneSize.x,
    (uImpactUv.y - 0.5) * uPlaneSize.y
  );
  vec2 deltaW = pos.xy - impactWorld;
  float distW = length(deltaW);
  float angleRand = aRand.y * 6.2831853;
  vec2 radDir = distW > 0.015 ? deltaW / distW : vec2(cos(angleRand), sin(angleRand));
  vec2 perpDir = vec2(-radDir.y, radDir.x);
  float nearFactor = exp(-swDist * 1.35);

  if (aTier < 0.5) {
    // === TIER 0: VOLUMETRIC ALPINE SNOW-VAPOR PLUMES (silky billowing cold mist clouds) ===
    float life = mix(2.0, 3.6, aRand.z);
    if (age >= life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }
    float lifeT = age / life;

    float puffSpd = (0.7 + nearFactor * 1.9) * mix(0.6, 1.35, aRand.w);
    vec3 v0 = vec3(
      radDir * puffSpd + perpDir * (aRand.y - 0.5) * 0.9,
      (aRand.z - 0.45) * 1.3
    );
    float drag = mix(3.4, 5.2, aRand.z);
    pos += v0 * (1.0 - exp(-drag * age)) / drag;

    // Smooth billowing drift in Curl Noise breeze
    float windStart = uTime - age;
    float stepDt = age / 4.0;
    for (int s = 0; s < 4; s++) {
      float lt = (float(s) + 0.5) * stepDt;
      vec3 cw = curlWind3D(pos * 0.85, windStart + lt);
      pos += cw * smoothstep(0.0, 0.5, lt) * 0.72 * stepDt;
    }

    vAngle = angleRand + age * mix(-0.45, 0.45, aRand.w);
    float birth = smoothstep(0.0, 0.14, age);
    float fade = 1.0 - smoothstep(0.32, 1.0, lifeT);
    // Whisper-soft painterly translucency so clouds layer into velvety volume
    vAlpha = birth * fade * mix(0.045, 0.105, aRand.x) * cov.y;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float camDist = max(1.5, -mvPos.z);
    // Gently billow & expand as cold vapor disperses
    float plumePx = mix(46.0, 118.0, aRand.x) * (0.55 + lifeT * 0.85);
    gl_PointSize = clamp(plumePx * uPixelRatio * uHeightFactor * (10.2 / camDist), 12.0 * uPixelRatio, 185.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPos;

  } else if (aTier > 1.5) {
    // === TIER 2: 5% CRISP 3D DEPTH-OF-FIELD ICE SPLINTERS ===
    float life = mix(0.95, 1.85, aRand.z);
    if (age >= life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }
    float lifeT = age / life;

    // Some splinters fly dramatically toward the camera lens (+Z) for real 3D cinematic depth!
    float speed = (1.9 + nearFactor * 4.4) * mix(0.65, 1.45, aRand.x);
    float zKick = aRand.w > 0.72
      ? mix(2.4, 5.2, (aRand.w - 0.72) / 0.28) // Near-camera hero bokeh splinters!
      : mix(-2.6, 1.6, aRand.w / 0.72);

    vec3 v0 = vec3(
      radDir * speed + perpDir * (aRand.y - 0.5) * 1.45,
      zKick
    );
    v0.y += 0.65 + aRand.x * 1.05;

    float drag = mix(1.05, 1.75, aRand.z);
    float invD = 1.0 / drag;
    float expD = exp(-drag * age);

    pos += v0 * (1.0 - expD) * invD;
    float grav = 4.25;
    pos.y -= (grav * invD) * age - (grav * invD * invD) * (1.0 - expD);

    vAngle = angleRand + age * mix(-12.0, 12.0, aRand.w);
    // Sharp specular moonlight glint as fractured ice splinter flips past light angle!
    float flipGlint = pow(max(0.0, sin(vAngle * 2.0 + aRand.x * 6.0)), 14.0);
    vGlint = flipGlint * (1.0 - lifeT * 0.6);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float camDist = max(1.1, -mvPos.z);

    // Depth-of-field blur increases smoothly when splinter flies close to lens (camDist < 7.0)
    vDofBlur = smoothstep(7.2, 2.6, camDist);

    float fadeIn = smoothstep(0.0, 0.03, age);
    float fadeOut = 1.0 - smoothstep(0.55, 1.0, lifeT);
    vAlpha = fadeIn * fadeOut * mix(0.58, 0.92, aRand.y) * (1.0 - vDofBlur * 0.48);

    float basePx = mix(3.2, 8.2, aRand.x) * (1.0 + vDofBlur * 2.4);
    gl_PointSize = clamp(basePx * uPixelRatio * uHeightFactor * (10.5 / camDist), 1.4 * uPixelRatio, 38.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPos;

  } else {
    // === TIER 1: FLOWING CURL-NOISE SNOW-POWDER RIBBONS & GLINTING MICRO-CRYSTALS ===
    bool isFlake = aRand.x > 0.72;
    float life = isFlake ? mix(3.1, 4.9, aRand.z) : mix(1.8, 3.4, aRand.z);
    if (age >= life) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }
    float lifeT = age / life;

    float puffSpd = (1.1 + nearFactor * 3.1) * mix(0.55, 1.5, aRand.w);
    vec3 v0 = vec3(
      radDir * puffSpd + perpDir * (aRand.y - 0.5) * 1.15,
      (aRand.z - 0.35) * (2.1 + nearFactor * 2.0)
    );
    v0.y += 0.28 + (aRand.w - 0.4) * 0.65;

    float drag = isFlake ? mix(4.2, 6.2, aRand.z) : mix(5.0, 7.8, aRand.z);
    float invD = 1.0 / drag;
    float expD = exp(-drag * age);
    pos += v0 * (1.0 - expD) * invD;

    // Track instantaneous velocity for subtle silky motion-stretch right at burst!
    vec3 instVel = v0 * expD;

    float windStart = uTime - age;
    float stepDt = age / 6.0;
    float swirlGain = isFlake ? mix(0.82, 1.24, aRand.y) : mix(0.96, 1.48, aRand.y);
    float settleSpd = isFlake ? mix(0.24, 0.48, aRand.z) : mix(0.08, 0.22, aRand.z);

    vec3 lastWind = vec3(0.0);
    for (int s = 0; s < 6; s++) {
      float lt = (float(s) + 0.5) * stepDt;
      float wRamp = smoothstep(0.02, 0.42, lt);
      lastWind = curlWind3D(pos + vec3(aRand.w * 1.2, 0.0, aRand.y * 1.1), windStart + lt) * swirlGain * wRamp;
      pos += (lastWind + vec3(0.0, -settleSpd * wRamp, 0.0)) * stepDt;
    }

    vec2 totalVel2D = instVel.xy + lastWind.xy * 0.45;
    float speed2D = length(totalVel2D);
    // Align sprite smoothly along flow velocity when moving briskly, creating painterly snow-squall streaks
    vAngle = speed2D > 0.25 ? atan(totalVel2D.y, totalVel2D.x) : angleRand + age * 0.8;
    vStretch = isFlake ? 1.0 : clamp(1.0 + speed2D * 0.36, 1.0, 2.35);

    // Subtle fleeting moonlight sparkle on ~14% of fine airborne snow crystals (feeds softly into lens bloom!)
    float sparkleMask = step(0.86, aRand.y);
    vGlint = sparkleMask * pow(max(0.0, sin(uTime * 5.2 + aRand.w * 18.0)), 10.0) * (1.0 - lifeT * 0.7);

    float birth = smoothstep(0.0, 0.06, age);
    float fadeOut = 1.0 - smoothstep(isFlake ? 0.52 : 0.38, 1.0, lifeT);
    float baseOp = isFlake
      ? mix(0.32, 0.74, aRand.y)
      : mix(0.16, 0.46, aRand.y) * (0.45 + 0.55 * filamentWeight);

    vAlpha = clamp(birth * fadeOut * baseOp * cov.y, 0.0, 0.86);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float camDist = max(1.1, -mvPos.z);
    vDofBlur = smoothstep(6.8, 2.8, camDist);

    float basePx = isFlake
      ? mix(4.8, 12.5, (aRand.x - 0.72) / 0.28)
      : mix(1.9, 5.4, aRand.x / 0.72) * (0.85 + vStretch * 0.42);
    basePx *= (1.0 + vDofBlur * 1.4);

    gl_PointSize = clamp(basePx * uPixelRatio * uHeightFactor * (10.5 / camDist), 1.1 * uPixelRatio, 30.0 * uPixelRatio);
    gl_Position = projectionMatrix * mvPos;
  }
}
`;

export const gpuSnowBurstFragmentShader = /* glsl */ `
precision highp float;

varying float vTier;
varying float vAlpha;
varying float vAngle;
varying float vStretch;
varying float vGlint;
varying float vDofBlur;
varying float vShade;

void main() {
  if (vAlpha < 0.003) discard;

  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  if (r > 0.5) discard;

  float c = cos(vAngle);
  float s = sin(vAngle);
  vec2 rp = mat2(c, s, -s, c) * p;

  // Cohesive Nordic winter snow-and-ice palette (rich cool shadows -> alabaster moonlight)
  vec3 coldShadow  = vec3(132.0, 152.0, 176.0) / 255.0;
  vec3 milkyIce    = vec3(198.0, 211.0, 225.0) / 255.0;
  vec3 snowSilver  = vec3(224.0, 233.0, 243.0) / 255.0;
  vec3 moonSparkle = vec3(242.0, 247.0, 252.0) / 255.0;

  if (vTier < 0.5) {
    // Tier 0: Painterly billowing snow-vapor plume (wispy asymmetric soft mist — never a circular disc!)
    float ang = atan(rp.y, rp.x);
    float wisp = 1.0 + 0.16 * sin(ang * 2.0 + vShade * 6.0) + 0.11 * cos(ang * 3.0 - vShade * 9.0);
    float rr = length(rp) * wisp;
    float mist = exp(-rr * rr * 7.2) * smoothstep(0.5, 0.06, rr);
    vec3 col = mix(coldShadow, milkyIce, 0.58 + 0.35 * (0.5 - p.y));
    gl_FragColor = vec4(col, mist * vAlpha);

  } else if (vTier > 1.5) {
    // Tier 2: 5% 3D Depth-of-Field fractured ice splinter
    float ang = atan(rp.y, rp.x);
    float poly = 0.34 + 0.09 * cos(ang * 3.0 + vShade * 6.0) + 0.05 * sin(ang * 5.0);
    float d = length(rp * vec2(1.0, 1.48)) - poly;
    // Soften edge smoothly when splinter flies near the camera lens (35mm optical bokeh!)
    float edgeSoft = mix(0.045, 0.22, vDofBlur);
    float mask = 1.0 - smoothstep(-edgeSoft, edgeSoft, d);
    if (mask < 0.01) discard;

    float facet = clamp(0.52 + rp.y * 1.4 - rp.x * 1.1, 0.0, 1.0);
    vec3 col = mix(coldShadow, milkyIce, facet * 0.85);
    col = mix(col, moonSparkle, vGlint * 0.85);
    gl_FragColor = vec4(col, mask * vAlpha);

  } else {
    // Tier 1: Flowing velocity-stretched snow-powder ribbons & glinting micro-crystals
    vec2 stretched = vec2(rp.x / max(1.0, vStretch), rp.y * mix(1.0, 1.35, (vStretch - 1.0) / 1.35));
    float rr = length(stretched);
    float falloffK = mix(14.5, 7.5, vDofBlur);
    float softBody = exp(-rr * rr * falloffK) * smoothstep(0.5, 0.1, rr);
    if (softBody < 0.006) discard;

    vec3 col = mix(milkyIce, snowSilver, 0.45 + 0.55 * vShade);
    // Subtle bright moonlight micro-glint (triggers gentle cinema bloom!)
    col = mix(col, moonSparkle, vGlint * 0.92);
    float alphaBoost = 1.0 + vGlint * 0.65;
    gl_FragColor = vec4(col, clamp(softBody * vAlpha * alphaBoost, 0.0, 0.95));
  }
}
`;
