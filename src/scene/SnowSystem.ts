import * as THREE from 'three';
import { snowFragmentShader, snowVertexShader } from '../shaders/snowShader';

interface AmbientSnowState {
  baseSpeedY: number;
  driftX: number;
  phase: number;
  layer: number;
  z: number;
}

/**
 * Natural three-depth-layer outdoor winter snowfall with soft optical depth-of-field.
 * Uses NormalBlending so overlapping snow clumps remain soft overcast snow tones (never pure white).
 */
export class SnowSystem {
  public readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private readonly count: number;
  private readonly positions: Float32Array;
  private readonly states: AmbientSnowState[] = [];
  private readonly cameraZ: number;
  private readonly tanHalfFov: number;
  private aspect = 16 / 9;

  constructor(cameraZ: number, fovDeg: number, pixelRatio: number) {
    this.cameraZ = cameraZ;
    this.tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));

    const farCount = 720;
    const midCount = 380;
    const nearCount = 62;
    this.count = farCount + midCount + nearCount;

    this.positions = new Float32Array(this.count * 3);
    const sizes = new Float32Array(this.count);
    const layers = new Float32Array(this.count);
    const phases = new Float32Array(this.count);
    const spins = new Float32Array(this.count);
    const opacities = new Float32Array(this.count);

    let idx = 0;

    const addLayer = (
      n: number,
      layer: number,
      zMin: number,
      zMax: number,
      sizeMin: number,
      sizeMax: number,
      speedMin: number,
      speedMax: number,
      opMin: number,
      opMax: number
    ) => {
      for (let i = 0; i < n; i++) {
        const z = THREE.MathUtils.lerp(zMin, zMax, Math.random());
        const { halfW, halfH } = this.getBoundsAtZ(z);
        const x = (Math.random() * 2 - 1) * halfW * 1.15;
        const y = (Math.random() * 2 - 1) * halfH * 1.15;

        const i3 = idx * 3;
        this.positions[i3] = x;
        this.positions[i3 + 1] = y;
        this.positions[i3 + 2] = z;

        sizes[idx] = THREE.MathUtils.lerp(sizeMin, sizeMax, Math.random());
        layers[idx] = layer;
        const phase = Math.random();
        phases[idx] = phase;
        spins[idx] = (Math.random() - 0.5) * (layer === 1 ? 0.9 : 0.35);
        opacities[idx] = THREE.MathUtils.lerp(opMin, opMax, Math.random());

        this.states.push({
          baseSpeedY: THREE.MathUtils.lerp(speedMin, speedMax, Math.random()),
          driftX: (Math.random() - 0.5) * 0.26,
          phase,
          layer,
          z
        });
        idx++;
      }
    };

    // Far misty winter snow depth
    addLayer(farCount, 0, -11.5, -4.8, 3.0, 6.8, 0.2, 0.48, 0.16, 0.42);
    // Midground natural soft snowflakes
    addLayer(midCount, 1, -4.6, -0.9, 6.5, 14.2, 0.42, 0.85, 0.34, 0.72);
    // Foreground out-of-focus soft winter snow puffs
    addLayer(nearCount, 2, -0.4, 3.0, 22.0, 48.0, 0.52, 1.05, 0.12, 0.28);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aLayer', new THREE.BufferAttribute(layers, 1));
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

  private getBoundsAtZ(z: number): { halfW: number; halfH: number } {
    const dist = Math.max(2.0, this.cameraZ - z);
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

    const gustX =
      (0.18 + Math.sin(elapsedTime * 0.25) * 0.24 + Math.sin(elapsedTime * 0.61 + 1.2) * 0.1) *
      windBoost;

    for (let i = 0; i < this.count; i++) {
      const st = this.states[i];
      const i3 = i * 3;

      let x = this.positions[i3];
      let y = this.positions[i3 + 1];
      const z = this.positions[i3 + 2];

      const pAngle = elapsedTime * (0.44 + st.layer * 0.14) + st.phase * Math.PI * 2;
      const swayX = Math.sin(pAngle + y * 0.34) * (0.16 + st.layer * 0.08);
      const swayY = Math.cos(pAngle * 0.7 + x * 0.24) * 0.07;

      x += (gustX * (0.65 + st.layer * 0.32) + st.driftX + swayX) * dt;
      y -= (st.baseSpeedY + swayY) * dt;

      const { halfW, halfH } = this.getBoundsAtZ(z);
      const marginX = halfW * 1.18;
      const marginY = halfH * 1.18;

      if (y < -marginY) {
        y = marginY;
        x = (Math.random() * 2 - 1) * marginX;
      } else if (y > marginY) {
        y = -marginY;
      }

      if (x < -marginX) x = marginX;
      else if (x > marginX) x = -marginX;

      this.positions[i3] = x;
      this.positions[i3 + 1] = y;
    }

    this.points.geometry.attributes.position.needsUpdate = true;
  }

  public dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
