export const snowVertexShader = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute float aSpin;
attribute float aOpacity;

uniform float uTime;
uniform float uPixelRatio;
uniform float uHeightFactor;

varying float vPhase;
varying float vSpin;
varying float vOpacity;
varying float vDofBlur;
varying float vDepthFade;

/**
 * 3D Perspective Sky-to-Screen Snowfall Vertex Shader:
 * - Emerges softly from distant overcast sky (far camDist ~27 -> fade in)
 * - Sharpens cleanly in mid-air (camDist ~10..16)
 * - Blooms smoothly into creamy 35mm foreground Bokeh as it falls toward the glass screen (camDist < 7.5)
 * - Softly vanishes right before crossing the camera lens (camDist < 2.2)
 */
void main() {
  vPhase = aPhase;
  vSpin = aSpin;

  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float camDist = -mvPosition.z;

  if (camDist <= 1.4 || camDist >= 29.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vOpacity = 0.0;
    vDofBlur = 0.0;
    vDepthFade = 0.0;
    return;
  }

  // Smooth emergence from distant winter sky mist & gentle disappearance right at screen/lens
  float farFade = smoothstep(28.0, 20.5, camDist);
  float nearFade = smoothstep(1.6, 4.6, camDist);
  vDepthFade = clamp((camDist - 7.5) / 18.0, 0.0, 1.0);

  // Continuous optical Circle-of-Confusion: crisp around mid-plane, creamy bokeh close to screen!
  float nearBokeh = smoothstep(8.2, 2.8, camDist);
  float farSoft = smoothstep(18.0, 26.5, camDist) * 0.45;
  vDofBlur = clamp(max(nearBokeh, farSoft), 0.0, 1.0);

  // Subtle attenuation as close-up bokeh expands across more screen pixels
  vOpacity = aOpacity * farFade * nearFade * (1.0 - nearBokeh * 0.56);

  // True 3D perspective size scaling + soft bokeh expansion near the screen
  float bokehExpand = 1.0 + nearBokeh * 2.35;
  float pointSize = aSize * bokehExpand * uPixelRatio * uHeightFactor * (13.5 / camDist);
  gl_PointSize = clamp(pointSize, 1.15 * uPixelRatio, 118.0 * uPixelRatio);

  gl_Position = projectionMatrix * mvPosition;
}
`;

export const snowFragmentShader = /* glsl */ `
precision highp float;

uniform float uTime;

varying float vPhase;
varying float vSpin;
varying float vOpacity;
varying float vDofBlur;
varying float vDepthFade;

/**
 * Continuous Optical Depth-of-Field Snowflake Shader:
 * Seamlessly morphs from hazy distant winter sky motes -> organic crisp mid-air flakes
 * -> velvety 35mm cinema-lens foreground bokeh orbs as flakes fall straight toward the screen.
 */
void main() {
  if (vOpacity < 0.003) discard;

  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  if (r > 0.5) discard;

  vec3 farSnow = vec3(154.0, 173.0, 196.0) / 255.0;
  vec3 nearSnow = vec3(220.0, 230.0, 240.0) / 255.0;
  vec3 col = mix(nearSnow, farSnow, vDepthFade * 0.78);

  // Rotate organic mid-air snowflake silhouette gently as it tumbles downward toward the screen
  float rot = vPhase * 6.2831 + uTime * vSpin;
  float c = cos(rot);
  float s = sin(rot);
  vec2 rp = mat2(c, -s, s, c) * p;
  float ang = atan(rp.y, rp.x);

  // Soft 5/6-lobed natural fluffy snowflake (zero hard circles, zero triangles)
  float wobble = 1.0 + (0.075 * cos(ang * 6.0 + vPhase * 9.0) + 0.05 * sin(ang * 5.0)) * (1.0 - vDofBlur);
  float rr = length(rp) * wobble;

  // Crisp mid-focus snow profile
  float crispCore = exp(-rr * rr * 15.5);
  float crispHalo = smoothstep(0.48, 0.12, rr) * 0.46;
  float crispShape = clamp(crispCore * 0.76 + crispHalo * 0.46, 0.0, 1.0);

  // Creamy out-of-focus 35mm lens Bokeh profile as flake approaches screen
  float bokehDisc = smoothstep(0.49, 0.06, r) * 0.52 + exp(-r * r * 5.5) * 0.48;

  float shape = mix(crispShape, bokehDisc, vDofBlur);
  float shimmer = 0.84 + 0.16 * sin(uTime * 1.5 + vPhase * 14.0);
  float alpha = shape * vOpacity * shimmer;

  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}
`;
