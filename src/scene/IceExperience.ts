import * as THREE from 'three';
import { FrostAudioEngine } from '../audio/FrostAudioEngine';
import { backgroundFragmentShader, backgroundVertexShader } from '../shaders/backgroundShader';
import { iceWindowFragmentShader, iceWindowVertexShader } from '../shaders/iceWindowShader';
import { postProcessFragmentShader, postProcessVertexShader } from '../shaders/postProcessShader';
import type { IcePhase, StrikeCoords } from '../types';
import { GpuIceBurstSystem } from './GpuIceBurstSystem';
import { SnowSystem } from './SnowSystem';

const bgBlitVertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const bgBlitFragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tBackground;
void main() {
  gl_FragColor = vec4(texture2D(tBackground, vUv).rgb, 1.0);
}
`;

const CAMERA_FOV = 45;
const CAMERA_Z = 10;
const FREEZE_DURATION = 6.2;
const EARLY_STRIKE_FROST = 0.42;
const HIT_STOP_DURATION = 0.06;   // Exact 60ms physical hit-stop
const WAVE_CLEAR_DURATION = 1.12; // Time by which shockwave dissolves entire ice slab

interface IceExperienceCallbacks {
  onFirstInteract?: () => void;
}

/**
 * 3-Pass Cinema WebGL Pipeline:
 * Pass 1 (bgRenderTarget): Nordic blue-hour winter atmosphere + 3-layer DOF snowfall
 * Pass 2 (sceneRenderTarget): High-contrast natural ice (lacy frost ferns, parallax bubbles,
 *         brittle angular shear cleavage, backlit breaking rim) + 3-Tier GPU snow burst
 * Pass 3 (Screen): Selective cinema-lens highlight bloom, Nordic S-curve grading & 35mm film grain
 */
export class IceExperience {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: IceExperienceCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly bgCamera: THREE.PerspectiveCamera;
  private readonly postCamera: THREE.OrthographicCamera;

  private readonly bgScene: THREE.Scene;
  private readonly mainScene: THREE.Scene;
  private readonly postScene: THREE.Scene;

  private readonly bgRenderTarget: THREE.WebGLRenderTarget;
  private readonly sceneRenderTarget: THREE.WebGLRenderTarget;

  private readonly bgGradientMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly bgBlitMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly iceWindowMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly postMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  private readonly snowSystem: SnowSystem;
  private readonly gpuBurst: GpuIceBurstSystem;
  public readonly audio: FrostAudioEngine;

  // Viewport & world window plane metrics
  private cssWidth = window.innerWidth;
  private cssHeight = window.innerHeight;
  private pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  private planeWidth = 10;
  private planeHeight = 6;

  // State machine
  private phase: IcePhase = 'SNOWING';
  private phaseTimer = 0;
  private snowPhaseDuration = 1.25;
  private frostProgress = 0;
  private frostAtShatter = 1;
  private iceSeed = Math.random() * 35 + 2.1;

  private strikeAge = 0;
  private waveLaunched = false;
  private strikePanX = 0;
  private nextCrystalAudioTimer = 0.35;
  private hasInteractedOnce = false;

  // Heavy-inertia cursor parallax for living optical ice depth
  private readonly cursorTarget = new THREE.Vector2(0.5, 0.5);
  private readonly cursorSmooth = new THREE.Vector2(0.5, 0.5);

  // Critically damped physical spring camera micro-shake
  private shakeX = 0;
  private shakeY = 0;
  private shakeVelX = 0;
  private shakeVelY = 0;

  // Render loop
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedTime = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, callbacks: IceExperienceCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.cssWidth, this.cssHeight, false);
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.computeWindowPlaneSize();

    const aspect = this.cssWidth / Math.max(1, this.cssHeight);
    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, aspect, 0.1, 100);
    this.camera.position.set(0, 0, CAMERA_Z);
    this.camera.lookAt(0, 0, 0);

    this.bgCamera = new THREE.PerspectiveCamera(CAMERA_FOV, aspect, 0.1, 100);
    this.bgCamera.position.set(0, 0, CAMERA_Z);
    this.bgCamera.lookAt(0, 0, 0);

    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const drawSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(drawSize);
    const rtW = Math.max(2, Math.round(drawSize.x));
    const rtH = Math.max(2, Math.round(drawSize.y));

    const rtOptions: THREE.RenderTargetOptions = {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false
    };
    this.bgRenderTarget = new THREE.WebGLRenderTarget(rtW, rtH, rtOptions);
    this.sceneRenderTarget = new THREE.WebGLRenderTarget(rtW, rtH, rtOptions);

    // Pass 1: Outdoor winter atmosphere + ambient snow
    this.bgScene = new THREE.Scene();
    const bgMat = new THREE.ShaderMaterial({
      vertexShader: backgroundVertexShader,
      fragmentShader: backgroundFragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uResolution: { value: new THREE.Vector2(rtW, rtH) },
        uTime: { value: 0 },
        uCursor: { value: this.cursorSmooth.clone() }
      }
    });
    this.bgGradientMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
    this.bgGradientMesh.frustumCulled = false;
    this.bgGradientMesh.renderOrder = -100;
    this.bgScene.add(this.bgGradientMesh);

    this.snowSystem = new SnowSystem(CAMERA_Z, CAMERA_FOV, this.pixelRatio);
    this.snowSystem.setViewport(this.cssWidth, this.cssHeight, this.pixelRatio);
    this.bgScene.add(this.snowSystem.points);

    // Pass 2: Main scene (background blit + natural glacial ice + 3-tier GPU particles)
    this.mainScene = new THREE.Scene();

    const blitMat = new THREE.ShaderMaterial({
      vertexShader: bgBlitVertexShader,
      fragmentShader: bgBlitFragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tBackground: { value: this.bgRenderTarget.texture }
      }
    });
    this.bgBlitMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blitMat);
    this.bgBlitMesh.frustumCulled = false;
    this.bgBlitMesh.renderOrder = -50;
    this.mainScene.add(this.bgBlitMesh);

    const iceMat = new THREE.ShaderMaterial({
      vertexShader: iceWindowVertexShader,
      fragmentShader: iceWindowFragmentShader,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        tBackground: { value: this.bgRenderTarget.texture },
        uResolution: { value: new THREE.Vector2(rtW, rtH) },
        uTime: { value: 0 },
        uFrostProgress: { value: 0 },
        uIceSeed: { value: this.iceSeed },
        uCursor: { value: this.cursorSmooth.clone() },
        uImpactActive: { value: 0 },
        uImpactUv: { value: new THREE.Vector2(0.5, 0.5) },
        uStrikeAge: { value: 0 },
        uWaveTime: { value: 0 },
        uFrostAtShatter: { value: 1 }
      }
    });
    this.iceWindowMesh = new THREE.Mesh(
      this.createOverscannedWindowGeometry(this.planeWidth, this.planeHeight),
      iceMat
    );
    this.iceWindowMesh.frustumCulled = false;
    this.iceWindowMesh.renderOrder = 0;
    this.iceWindowMesh.visible = false;
    this.mainScene.add(this.iceWindowMesh);

    const isCompact = Math.min(this.cssWidth, this.cssHeight) < 620;
    this.gpuBurst = new GpuIceBurstSystem(this.pixelRatio, isCompact);
    this.gpuBurst.setViewport(
      this.cssWidth,
      this.cssHeight,
      this.planeWidth,
      this.planeHeight,
      this.pixelRatio
    );
    this.mainScene.add(this.gpuBurst.points);

    // Pass 3: Filmic bloom, Nordic blue-hour grading & 35mm optical grain
    this.postScene = new THREE.Scene();
    const postMat = new THREE.ShaderMaterial({
      vertexShader: postProcessVertexShader,
      fragmentShader: postProcessFragmentShader,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: this.sceneRenderTarget.texture },
        uResolution: { value: new THREE.Vector2(rtW, rtH) },
        uTime: { value: 0 }
      }
    });
    this.postMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat);
    this.postMesh.frustumCulled = false;
    this.postScene.add(this.postMesh);

    this.audio = new FrostAudioEngine();

    this.canvas.addEventListener('pointerdown', this.handlePointerDown, { passive: false });
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('resize', this.handleResize);
  }

  private computeWindowPlaneSize(): void {
    const aspect = this.cssWidth / Math.max(1, this.cssHeight);
    this.planeHeight = 2 * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV * 0.5)) * CAMERA_Z;
    this.planeWidth = this.planeHeight * aspect;
  }

  private createOverscannedWindowGeometry(width: number, height: number): THREE.PlaneGeometry {
    const overscan = 1.08;
    const geo = new THREE.PlaneGeometry(width * overscan, height * overscan);
    const uvAttr = geo.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(
        i,
        (uvAttr.getX(i) - 0.5) * overscan + 0.5,
        (uvAttr.getY(i) - 0.5) * overscan + 0.5
      );
    }
    uvAttr.needsUpdate = true;
    return geo;
  }

  private screenToStrikeCoords(clientX: number, clientY: number): StrikeCoords {
    const rect = this.canvas.getBoundingClientRect();
    const uvX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const uvY = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
    return {
      uvX,
      uvY,
      worldX: (uvX - 0.5) * this.planeWidth,
      worldY: (uvY - 0.5) * this.planeHeight,
      panX: uvX * 2 - 1
    };
  }

  private canStrikeNow(): boolean {
    if (this.phase === 'FROZEN') return true;
    if (this.phase === 'FREEZING' && this.frostProgress >= EARLY_STRIKE_FROST) return true;
    return false;
  }

  private handlePointerMove = (e: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / Math.max(1, rect.height)));
    this.cursorTarget.set(nx, ny);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();

    this.audio.unlock();
    if (!this.hasInteractedOnce) {
      this.hasInteractedOnce = true;
      this.callbacks.onFirstInteract?.();
    }

    const coords = this.screenToStrikeCoords(e.clientX, e.clientY);
    this.cursorTarget.set(coords.uvX, coords.uvY);

    if (!this.canStrikeNow()) return;
    this.triggerHandStrike(coords);
  };

  private triggerHandStrike(coords: StrikeCoords): void {
    this.phase = 'SHATTERING';
    this.phaseTimer = 0;
    this.strikeAge = 0;
    this.waveLaunched = false;
    this.strikePanX = coords.panX;
    this.frostAtShatter = Math.max(EARLY_STRIKE_FROST, this.frostProgress);

    const iceU = this.iceWindowMesh.material.uniforms;
    iceU.uImpactActive.value = 1;
    iceU.uImpactUv.value.set(coords.uvX, coords.uvY);
    iceU.uStrikeAge.value = 0;
    iceU.uWaveTime.value = 0;
    iceU.uFrostAtShatter.value = this.frostAtShatter;
    this.iceWindowMesh.visible = true;

    this.gpuBurst.trigger(coords.uvX, coords.uvY, this.iceSeed, this.frostAtShatter);

    const angle = Math.random() * Math.PI * 2;
    this.shakeVelX += Math.cos(angle) * 2.8;
    this.shakeVelY += Math.sin(angle) * 2.8 - 1.4;

    this.audio.playThickIceImpact(coords.panX);
  }

  private updateStateMachine(dt: number): void {
    this.phaseTimer += dt;

    if (this.phase === 'SNOWING') {
      this.frostProgress = 0;
      this.iceWindowMesh.visible = false;
      this.audio.updateFreezeMuffling(0);

      if (this.phaseTimer >= this.snowPhaseDuration) {
        this.phase = 'FREEZING';
        this.phaseTimer = 0;
        this.frostProgress = 0;
        this.iceWindowMesh.visible = true;

        const iceU = this.iceWindowMesh.material.uniforms;
        iceU.uIceSeed.value = this.iceSeed;
        iceU.uImpactActive.value = 0;
        iceU.uStrikeAge.value = 0;
        iceU.uWaveTime.value = 0;
        this.nextCrystalAudioTimer = 0.4;
      }
    } else if (this.phase === 'FREEZING') {
      this.frostProgress = Math.min(1, this.frostProgress + dt / FREEZE_DURATION);
      this.audio.updateFreezeMuffling(this.frostProgress);

      this.nextCrystalAudioTimer -= dt;
      if (this.nextCrystalAudioTimer <= 0 && this.frostProgress > 0.06 && this.frostProgress < 0.96) {
        this.audio.playFrostCrystallize(this.frostProgress);
        this.nextCrystalAudioTimer = 0.24 + Math.random() * 0.44;
      }

      if (this.frostProgress >= 1) {
        this.frostProgress = 1;
        this.phase = 'FROZEN';
        this.phaseTimer = 0;
      }
    } else if (this.phase === 'FROZEN') {
      this.frostProgress = 1;
      this.audio.updateFreezeMuffling(1);
    } else if (this.phase === 'SHATTERING') {
      this.strikeAge += dt;

      const iceU = this.iceWindowMesh.material.uniforms;
      iceU.uStrikeAge.value = this.strikeAge;

      if (this.strikeAge >= HIT_STOP_DURATION) {
        if (!this.waveLaunched) {
          this.waveLaunched = true;
          this.audio.playSnowDispersalAndOpen(this.strikePanX);
          this.shakeVelX += (Math.random() - 0.5) * 1.9;
          this.shakeVelY += (Math.random() - 0.5) * 1.9;
        }
        const waveTime = this.strikeAge - HIT_STOP_DURATION;
        iceU.uWaveTime.value = waveTime;

        if (waveTime >= WAVE_CLEAR_DURATION) {
          this.phase = 'SNOWING';
          this.phaseTimer = 0;
          this.snowPhaseDuration = 2.65;
          this.frostProgress = 0;
          this.iceSeed = (this.iceSeed + 6.73 + Math.random() * 5.8) % 97.0;
          this.iceWindowMesh.visible = false;
          iceU.uImpactActive.value = 0;
          iceU.uWaveTime.value = 0;
        }
      }
    }

    this.canvas.classList.toggle('interactive', this.canStrikeNow());
  }

  private updateCameraSpring(dt: number): void {
    const stiffness = 340;
    const damping = 28;

    const ax = -stiffness * this.shakeX - damping * this.shakeVelX;
    const ay = -stiffness * this.shakeY - damping * this.shakeVelY;

    this.shakeVelX += ax * dt;
    this.shakeVelY += ay * dt;
    this.shakeX += this.shakeVelX * dt;
    this.shakeY += this.shakeVelY * dt;

    if (
      Math.abs(this.shakeX) < 1e-4 &&
      Math.abs(this.shakeY) < 1e-4 &&
      Math.abs(this.shakeVelX) < 1e-4 &&
      Math.abs(this.shakeVelY) < 1e-4
    ) {
      this.shakeX = 0;
      this.shakeY = 0;
      this.shakeVelX = 0;
      this.shakeVelY = 0;
    }

    // Subtle cinema parallax drift coupled smoothly with physical spring recoil
    const paraX = (this.cursorSmooth.x - 0.5) * 0.14;
    const paraY = (this.cursorSmooth.y - 0.5) * 0.09;

    this.camera.position.set(this.shakeX + paraX * 0.35, this.shakeY + paraY * 0.35, CAMERA_Z);
    this.bgCamera.position.set(this.shakeX * 0.55 + paraX, this.shakeY * 0.55 + paraY, CAMERA_Z);
  }

  private renderFrame = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.renderFrame);

    if (this.lastFrameMs === 0) {
      this.lastFrameMs = nowMs;
    }
    const rawDt = Math.max(0.001, Math.min(0.05, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    const inHitStop = this.phase === 'SHATTERING' && this.strikeAge < HIT_STOP_DURATION;
    const simDt = inHitStop ? rawDt * 0.08 : rawDt;
    this.elapsedTime += rawDt;

    // Smooth heavy-inertia pointer interpolation
    const cursorLerp = 1 - Math.exp(-4.2 * rawDt);
    this.cursorSmooth.lerp(this.cursorTarget, cursorLerp);

    this.updateStateMachine(rawDt);
    this.updateCameraSpring(rawDt);

    const windBoost = this.waveLaunched && this.phase === 'SHATTERING' ? 1.55 : 1.0;
    this.snowSystem.update(simDt, this.elapsedTime, windBoost);
    this.gpuBurst.update(rawDt, this.elapsedTime, !inHitStop);

    // Sync uniforms
    this.bgGradientMesh.material.uniforms.uTime.value = this.elapsedTime;
    this.bgGradientMesh.material.uniforms.uCursor.value.copy(this.cursorSmooth);

    const iceU = this.iceWindowMesh.material.uniforms;
    iceU.uTime.value = this.elapsedTime;
    iceU.uCursor.value.copy(this.cursorSmooth);
    const visualFrost =
      this.frostProgress <= 0
        ? 0
        : this.frostProgress >= 1
          ? 1
          : this.frostProgress * this.frostProgress * (3 - 2 * this.frostProgress) * 0.35 +
            this.frostProgress * 0.65;
    iceU.uFrostProgress.value = visualFrost;

    this.postMesh.material.uniforms.uTime.value = this.elapsedTime;

    // Pass 1: Background sky + 3-layer DOF snow -> bgRenderTarget
    this.renderer.setRenderTarget(this.bgRenderTarget);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.bgScene, this.bgCamera);

    // Pass 2: Main scene (bg + sculpted translucent ice + 3-tier GPU particles) -> sceneRenderTarget
    this.renderer.setRenderTarget(this.sceneRenderTarget);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.mainScene, this.camera);

    // Pass 3: Cinema-lens selective bloom, Nordic grading & 35mm organic film grain -> screen
    this.renderer.setRenderTarget(null);
    this.renderer.clear(true, false, false);
    this.renderer.render(this.postScene, this.postCamera);
  };

  private handleResize = (): void => {
    this.cssWidth = window.innerWidth;
    this.cssHeight = window.innerHeight;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.cssWidth, this.cssHeight, false);

    this.computeWindowPlaneSize();

    const aspect = this.cssWidth / Math.max(1, this.cssHeight);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.bgCamera.aspect = aspect;
    this.bgCamera.updateProjectionMatrix();

    const drawSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(drawSize);
    const rtW = Math.max(2, Math.round(drawSize.x));
    const rtH = Math.max(2, Math.round(drawSize.y));
    this.bgRenderTarget.setSize(rtW, rtH);
    this.sceneRenderTarget.setSize(rtW, rtH);

    this.bgGradientMesh.material.uniforms.uResolution.value.set(rtW, rtH);
    this.iceWindowMesh.material.uniforms.uResolution.value.set(rtW, rtH);
    this.postMesh.material.uniforms.uResolution.value.set(rtW, rtH);

    this.iceWindowMesh.geometry.dispose();
    this.iceWindowMesh.geometry = this.createOverscannedWindowGeometry(
      this.planeWidth,
      this.planeHeight
    );

    this.snowSystem.setViewport(this.cssWidth, this.cssHeight, this.pixelRatio);
    this.gpuBurst.setViewport(
      this.cssWidth,
      this.cssHeight,
      this.planeWidth,
      this.planeHeight,
      this.pixelRatio
    );
  };

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.renderFrame);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('resize', this.handleResize);
    this.audio.dispose();
    this.snowSystem.dispose();
    this.gpuBurst.dispose();

    this.bgGradientMesh.geometry.dispose();
    this.bgGradientMesh.material.dispose();
    this.bgBlitMesh.geometry.dispose();
    this.bgBlitMesh.material.dispose();
    this.iceWindowMesh.geometry.dispose();
    this.iceWindowMesh.material.dispose();
    this.postMesh.geometry.dispose();
    this.postMesh.material.dispose();
    this.bgRenderTarget.dispose();
    this.sceneRenderTarget.dispose();
    this.renderer.dispose();
  }
}
