import * as THREE from 'three';
import { snowFragmentShader, snowVertexShader } from '../shaders/snowShader';

interface SkySnowParticle {
  vx: number;
  vy: number;
  vz: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
}

const Z_SKY_FAR = -17.5;
const Z_SCREEN_NEAR = 8.2;

/**
 * 3D Sky-to-Screen Snowfall System:
 * Snowflakes emerge high in the distant overcast winter sky (z ≈ -17.5) and fall
 * downward (-Y) and forward (+Z) directly toward the glass screen & viewer,
 * naturally growing in 3D perspective and blooming into creamy foreground Bokeh.
 */
export class SnowSystem {
  public readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private readonly count = 1480;
  private readonly positions: Float32Array;
  private readonly states: SkySnowParticle[] = [];
  private readonly cameraZ: number;
  private readonly tanHalfFov: number;
  private aspect = 16 / 9;

  constructor(cameraZ: number, fovDeg: number, pixelRatio: number) {
    this.cameraZ = cameraZ;
    this.tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));

    this.positions = new Float32Array(this.count * 3);
    const sizes = new Float32Array(this.count);
    const phases = new Float32Array(this.count);
    const spins = new Float32Array(this.count);
    const opacities = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      // Natural mix of delicate tiny flakes and plush fuller flakes
      const sizeRoll = Math.random();
      sizes[i] =
        sizeRoll < 0.65
          ? THREE.MathUtils.lerp(4.2, 8.8, Math.random())
          : THREE.MathUtils.lerp(8.8, 15.8, Math.random());

      const phase = Math.random();
      phases[i] = phase;
      spins[i] = (Math.random() - 0.5) * 1.15;
      opacities[i] = THREE.MathUtils.lerp(0.32, 0.78, Math.random());

      // Velocity: primarily toward the screen (+Z) paired with graceful downward fall (-Y)
      // and slight breeze from upper-left moonlit sky toward lower-right
      const vz = THREE.MathUtils.lerp(2.4, 5.2, Math.random());
      const vy = -vz * THREE.MathUtils.lerp(0.18, 0.34, Math.random());
      const vx = vz * THREE.MathUtils.lerp(-0.04, 0.14, Math.random());

      const state: SkySnowParticle = {
        vx,
        vy,
        vz,
        swayAmp: THREE.MathUtils.lerp(0.18, 0.58, Math.random()),
        swayFreq: THREE.MathUtils.lerp(0.45, 1.05, Math.random()),
        phase
      };
      this.states.push(state);

      // Distribute uniformly across the full Z depth on frame 0 so sky-to-screen storm is immediately alive
      const initialZ = THREE.MathUtils.lerp(Z_SKY_FAR, Z_SCREEN_NEAR, Math.random());
      this.placeOnScreenBoundPath(i, state, initialZ);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSpin', new THREE.BufferAttribute(spins, 1));
    geometry.setAttribute('aOpacity', new THREE.BufferAttribute(opacities, 1));

    const material = new THREE.ShaderMaterial({
      vertexShader: snowVertexShader,
      fragmentShader: snowFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uHeightFactor: { value: 1.0 }
      }
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  /**
   * Picks a random landing coordinate across the full screen plane (z = 0) and projects backwards
   * along the flake's 3D fall velocity to depth `z`, guaranteeing uniform screen density with zero gaps.
   */
  private placeOnScreenBoundPath(index: number, st: SkySnowParticle, z: number): void {
    const screenHalfH = this.cameraZ * this.tanHalfFov;
    const screenHalfW = screenHalfH * this.aspect;

    // Target landing spot on the glass screen plane (slight overscan so edges stay lush)
    const targetX = (Math.random() * 2 - 1) * screenHalfW * 1.28;
    const targetY = (Math.random() * 2 - 1) * screenHalfH * 1.28;

    // Time offset from z = 0 plane (negative when high in distant sky z < 0, positive when near camera z > 0)
    const dtFromGlass = z / Math.max(0.5, st.vz);
    const x = targetX + st.vx * dtFromGlass;
    const y = targetY + st.vy * dtFromGlass;

    const i3 = index * 3;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;
  }

  private getBoundsAtZ(z: number): { halfW: number; halfH: number } {
    const dist = Math.max(1.8, this.cameraZ - z);
    const halfH = dist * this.tanHalfFov;
    const halfW = halfH * this.aspect;
    return { halfW, halfH };
  }

  public setViewport(width: number, height: number, pixelRatio: number): void {
    const prevAspect = this.aspect;
    this.aspect = Math.max(0.3, width / Math.max(1, height));
    this.points.material.uniforms.uPixelRatio.value = pixelRatio;
    this.points.material.uniforms.uHeightFactor.value = Math.max(0.68, Math.min(1.25, height / 900));

    if (Math.abs(this.aspect - prevAspect) > 0.08) {
      const ratio = this.aspect / prevAspect;
      for (let i = 0; i < this.count; i++) {
        this.positions[i * 3] *= ratio;
      }
      this.points.geometry.attributes.position.needsUpdate = true;
    }
  }

  public update(dt: number, elapsedTime: number, windBoost = 1.0): void {
    this.points.material.uniforms.uTime.value = elapsedTime;

    // Gentle breathing cross-breeze modulating lateral sway
    const gustX =
      (Math.sin(elapsedTime * 0.28) * 0.24 + Math.sin(elapsedTime * 0.67 + 1.1) * 0.11) * windBoost;

    for (let i = 0; i < this.count; i++) {
      const st = this.states[i];
      const i3 = i * 3;

      let x = this.positions[i3];
      let y = this.positions[i3 + 1];
      let z = this.positions[i3 + 2];

      const pAngle = elapsedTime * st.swayFreq + st.phase * Math.PI * 2;
      const swayX = Math.sin(pAngle + z * 0.22) * st.swayAmp;
      const swayY = Math.cos(pAngle * 0.8 + x * 0.18) * (st.swayAmp * 0.38);

      // Advance forward from sky toward screen (+Z) while drifting gently downward (-Y)
      x += (st.vx + gustX + swayX) * dt;
      y += (st.vy + swayY) * dt;
      z += st.vz * windBoost * dt;

      const { halfW, halfH } = this.getBoundsAtZ(z);
      const outOfFrame =
        z > Z_SCREEN_NEAR ||
        (z > -6.0 && (Math.abs(x) > halfW * 1.55 || y < -halfH * 1.55));

      if (outOfFrame) {
        // Respawn smoothly high in the distant winter sky (faded in cleanly by snowVertexShader)
        const respawnZ = Z_SKY_FAR + Math.random() * 3.8;
        this.placeOnScreenBoundPath(i, st, respawnZ);
      } else {
        this.positions[i3] = x;
        this.positions[i3 + 1] = y;
        this.positions[i3 + 2] = z;
      }
    }

    this.points.geometry.attributes.position.needsUpdate = true;
  }

  public dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
