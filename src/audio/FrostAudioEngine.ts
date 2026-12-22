/**
 * Pure Web Audio API procedural sound synthesizer tailored for natural thick ice & snow bursts:
 * - Ambient winter wind with dynamic low-pass muffling (1650Hz open -> 230Hz sealed under thick ice)
 * - Subtle high-frequency crystal growth micro-crackles during freezing
 * - Heavy thick-ice strike impact (deep low-frequency Thud + jagged natural internal Crack)
 * - Instant shockwave snow-powder dispersal spray + rapid LPF opening back to airy ethereal winter wind
 */
export class FrostAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbInput: GainNode | null = null;

  private windLpf: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private breezeGain: GainNode | null = null;

  private pinkBuffer: AudioBuffer | null = null;
  private whiteBuffer: AudioBuffer | null = null;

  private muted = false;
  private initialized = false;
  private windReleaseUntil = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.88, now, 0.045);
    }
  }

  public toggleMute(): boolean {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (!this.initialized) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.setupGraph(this.ctx);
      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private setupGraph(ctx: AudioContext): void {
    const sampleRate = ctx.sampleRate;

    // Master dynamics compressor to keep heavy thuds warm & snow sparkles silky
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.8;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.16;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = masterGain;

    if (!this.muted) {
      masterGain.gain.setTargetAtTime(0.88, ctx.currentTime, 0.3);
    }

    // Open-air snowy winter spatial reverb (soft procedural impulse response)
    const convolver = ctx.createConvolver();
    convolver.buffer = this.createSnowyAirIR(ctx, 2.2);

    const reverbLp = ctx.createBiquadFilter();
    reverbLp.type = 'lowpass';
    reverbLp.frequency.value = 5800;

    const reverbWet = ctx.createGain();
    reverbWet.gain.value = 0.36;

    const reverbInput = ctx.createGain();
    reverbInput.gain.value = 1.0;
    reverbInput.connect(convolver);
    convolver.connect(reverbLp);
    reverbLp.connect(reverbWet);
    reverbWet.connect(masterGain);
    this.reverbInput = reverbInput;

    // Pre-generate seamless noise buffers
    this.pinkBuffer = this.createPinkNoiseBuffer(ctx, sampleRate * 4);
    this.whiteBuffer = this.createWhiteNoiseBuffer(ctx, sampleRate * 2);

    // Outdoor snow-wind bed (Pink Noise -> Dynamic LPF 1650Hz <-> 230Hz <-> 2200Hz instant open)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.pinkBuffer;
    windSrc.loop = true;

    const windHpf = ctx.createBiquadFilter();
    windHpf.type = 'highpass';
    windHpf.frequency.value = 44;

    const windLpf = ctx.createBiquadFilter();
    windLpf.type = 'lowpass';
    windLpf.frequency.value = 1650;
    windLpf.Q.value = 0.65;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.17;

    windSrc.connect(windHpf);
    windHpf.connect(windLpf);
    windLpf.connect(windGain);
    windGain.connect(masterGain);
    windSrc.start();

    this.windLpf = windLpf;
    this.windGain = windGain;

    // Subtle open-sky high-altitude winter air breath
    const breezeSrc = ctx.createBufferSource();
    breezeSrc.buffer = this.pinkBuffer;
    breezeSrc.loop = true;

    const breezeBp = ctx.createBiquadFilter();
    breezeBp.type = 'bandpass';
    breezeBp.frequency.value = 520;
    breezeBp.Q.value = 4.2;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.13;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 160;
    lfo.connect(lfoDepth);
    lfoDepth.connect(breezeBp.frequency);
    lfo.start();

    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.032;

    breezeSrc.connect(breezeBp);
    breezeBp.connect(breezeGain);
    breezeGain.connect(masterGain);
    breezeGain.connect(reverbInput);
    breezeSrc.start();

    this.breezeGain = breezeGain;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, length: number): AudioBuffer {
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.085;
        b6 = white * 0.115926;
      }
      const fade = Math.min(2048, Math.floor(length * 0.05));
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
      }
    }
    return buffer;
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, length: number): AudioBuffer {
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createSnowyAirIR(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const ir = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 2.9) * (1 - Math.exp(-i / (ctx.sampleRate * 0.014)));
        data[i] = (Math.random() * 2 - 1) * env * 0.5;
      }
    }
    return ir;
  }

  private createPanner(ctx: AudioContext, panX: number): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, panX));
      return p;
    }
    return ctx.createGain();
  }

  /**
   * Muffled low-pass filter sweep as thick natural ice covers the view (1650Hz -> 230Hz).
   */
  public updateFreezeMuffling(frostProgress: number): void {
    if (!this.ctx || !this.windLpf || !this.windGain || !this.breezeGain) return;
    const now = this.ctx.currentTime;
    if (now < this.windReleaseUntil) return;

    const c = Math.max(0, Math.min(1, frostProgress));
    const cutoff = 1650 * Math.pow(230 / 1650, Math.pow(c, 0.84));
    this.windLpf.frequency.setTargetAtTime(cutoff, now, 0.14);
    this.windGain.gain.setTargetAtTime(0.175 - c * 0.048, now, 0.15);
    this.breezeGain.gain.setTargetAtTime(0.034 * (1 - c * 0.85), now, 0.16);
  }

  /**
   * Subtle delicate high-frequency needle ice crystallization sound while freezing.
   */
  public playFrostCrystallize(frostProgress: number): void {
    if (!this.ctx || !this.masterGain || !this.whiteBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const pan = this.createPanner(ctx, (Math.random() * 2 - 1) * 0.82);
    pan.connect(this.masterGain);

    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 5600 + Math.random() * 5200;
    bp.Q.value = 6.2;

    const env = ctx.createGain();
    const peak = (0.007 + Math.random() * 0.011) * (0.5 + frostProgress * 0.5);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + 0.0016);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.012 + Math.random() * 0.015);

    src.connect(bp);
    bp.connect(env);
    env.connect(pan);
    src.start(now, Math.random() * 1.4, 0.04);

    // Subtle tiny crystalline frost harmonic
    if (Math.random() < 0.42) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 5200 + Math.random() * 4400;
      const oEnv = ctx.createGain();
      oEnv.gain.setValueAtTime(0.0001, now);
      oEnv.gain.exponentialRampToValueAtTime(peak * 0.55, now + 0.002);
      oEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.028 + Math.random() * 0.024);
      osc.connect(oEnv);
      oEnv.connect(pan);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  }

  /**
   * t = 0ms (during 60ms hit-stop): Heavy thick natural ice impact — deep Thud + internal shear Crack.
   */
  public playThickIceImpact(panX: number): void {
    if (!this.ctx || !this.masterGain || !this.reverbInput || !this.whiteBuffer || this.muted) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const pan = this.createPanner(ctx, panX);
    pan.connect(this.masterGain);
    pan.connect(this.reverbInput);

    // 1. Heavy muffled low-frequency THUD (striking thick solid ice with palm/fist)
    const thudOsc = ctx.createOscillator();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(122, now);
    thudOsc.frequency.exponentialRampToValueAtTime(36, now + 0.13);

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.exponentialRampToValueAtTime(0.42, now + 0.004);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    thudOsc.connect(thudGain);
    thudGain.connect(pan);
    thudOsc.start(now);
    thudOsc.stop(now + 0.23);

    // Low-passed body impact punch noise
    const bodyNoise = ctx.createBufferSource();
    bodyNoise.buffer = this.pinkBuffer ?? this.whiteBuffer;
    const bodyLp = ctx.createBiquadFilter();
    bodyLp.type = 'lowpass';
    bodyLp.frequency.setValueAtTime(340, now);
    bodyLp.frequency.exponentialRampToValueAtTime(95, now + 0.11);

    const bodyEnv = ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.0001, now);
    bodyEnv.gain.exponentialRampToValueAtTime(0.36, now + 0.003);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    bodyNoise.connect(bodyLp);
    bodyLp.connect(bodyEnv);
    bodyEnv.connect(pan);
    bodyNoise.start(now, Math.random(), 0.16);

    // 2. Jagged Thick-Ice Shear CRACK (mid-high snapping fracture wave — dense & woody/icy, NOT thin glass)
    const crackLayers = [
      { delay: 0.0, freq: 1450, q: 2.2, amp: 0.34, dur: 0.055 },
      { delay: 0.014, freq: 2450, q: 2.8, amp: 0.26, dur: 0.048 },
      { delay: 0.031, freq: 3500, q: 3.4, amp: 0.18, dur: 0.045 }
    ];

    for (const layer of crackLayers) {
      const t0 = now + layer.delay;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(layer.freq * (0.92 + Math.random() * 0.16), t0);
      bp.Q.value = layer.q;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(layer.amp, t0 + 0.0018);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + layer.dur);

      src.connect(bp);
      bp.connect(env);
      env.connect(pan);
      src.start(t0, Math.random() * 1.2, layer.dur + 0.03);
    }

    // Deep lake-ice internal shear tension groan/snap overtones
    const shearFreqs = [640, 1180, 2140];
    for (let i = 0; i < shearFreqs.length; i++) {
      const f = shearFreqs[i] * (0.95 + Math.random() * 0.1);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.006);
      osc.frequency.exponentialRampToValueAtTime(f * 0.78, now + 0.09);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now + i * 0.006);
      env.gain.exponentialRampToValueAtTime(0.065 / (1 + i * 0.4), now + i * 0.006 + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

      osc.connect(env);
      env.connect(pan);
      osc.start(now + i * 0.006);
      osc.stop(now + 0.13);
    }
  }

  /**
   * t = 60ms (shockwave launch): Instant LPF opening into open airy wind + crisp high-frequency
   * snow-powder spray & delicate scattering ice particles.
   */
  public playSnowDispersalAndOpen(panX: number): void {
    if (!this.ctx || !this.masterGain || !this.reverbInput || !this.whiteBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Instant Low-Pass Filter opening: 230Hz -> 2200Hz in 0.22s for immediate ethereal winter openness!
    if (this.windLpf && this.windGain && this.breezeGain) {
      this.windReleaseUntil = now + 1.8;

      this.windLpf.frequency.cancelScheduledValues(now);
      const cur = Math.max(180, this.windLpf.frequency.value);
      this.windLpf.frequency.setValueAtTime(cur, now);
      this.windLpf.frequency.exponentialRampToValueAtTime(2200, now + 0.22);
      this.windLpf.frequency.exponentialRampToValueAtTime(1650, now + 1.65);

      this.windGain.gain.cancelScheduledValues(now);
      this.windGain.gain.setTargetAtTime(0.20, now, 0.09);
      this.breezeGain.gain.cancelScheduledValues(now);
      this.breezeGain.gain.setTargetAtTime(0.042, now, 0.12);
    }

    if (this.muted) return;

    // 2. Wide airy billowing powder-snow burst whoosh (sweeps upward as ice turns into powder snow)
    const spraySrc = ctx.createBufferSource();
    spraySrc.buffer = this.whiteBuffer;
    spraySrc.loop = true;

    const sprayHp = ctx.createBiquadFilter();
    sprayHp.type = 'highpass';
    sprayHp.frequency.setValueAtTime(1600, now);
    sprayHp.frequency.exponentialRampToValueAtTime(4200, now + 0.85);

    const sprayBp = ctx.createBiquadFilter();
    sprayBp.type = 'bandpass';
    sprayBp.frequency.setValueAtTime(2800, now);
    sprayBp.frequency.exponentialRampToValueAtTime(6400, now + 0.72);
    sprayBp.Q.value = 0.85;

    const sprayEnv = ctx.createGain();
    sprayEnv.gain.setValueAtTime(0.0001, now);
    sprayEnv.gain.exponentialRampToValueAtTime(0.16, now + 0.045);
    sprayEnv.gain.exponentialRampToValueAtTime(0.045, now + 0.55);
    sprayEnv.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

    spraySrc.connect(sprayHp);
    sprayHp.connect(sprayBp);
    sprayBp.connect(sprayEnv);
    sprayEnv.connect(this.masterGain);
    sprayEnv.connect(this.reverbInput);
    spraySrc.start(now, Math.random());
    spraySrc.stop(now + 1.5);

    // 3. High-frequency crisp scattering snow-grain & tiny ice-chip sparkles across stereo field
    const grainCount = 30;
    for (let i = 0; i < grainCount; i++) {
      const progress = i / grainCount;
      const delay = Math.pow(progress, 1.25) * 0.78 + Math.random() * 0.04;
      const t0 = now + delay;

      const pan = this.createPanner(
        ctx,
        Math.max(-0.92, Math.min(0.92, panX * 0.3 + (Math.random() * 2 - 1) * 0.88))
      );
      pan.connect(this.masterGain);
      pan.connect(this.reverbInput);

      const nSrc = ctx.createBufferSource();
      nSrc.buffer = this.whiteBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 4200 + Math.random() * 6400;
      bp.Q.value = 7.5 + Math.random() * 6.5;

      const amp = (0.068 - progress * 0.045) * (0.65 + Math.random() * 0.7);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(Math.max(0.005, amp), t0 + 0.0014);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.02 + Math.random() * 0.028);

      nSrc.connect(bp);
      bp.connect(env);
      env.connect(pan);
      nSrc.start(t0, Math.random() * 1.4, 0.06);
    }

    // 4. Whisper-soft ethereal winter air shimmer harmonics (subtle atmospheric clarity, never loud bells)
    const airHarmonics = [1174.66, 1479.98, 1760.0, 2349.32, 2637.02];
    for (let i = 0; i < airHarmonics.length; i++) {
      const t0 = now + 0.05 + i * 0.085 + Math.random() * 0.05;
      const pan = this.createPanner(ctx, (Math.random() * 2 - 1) * 0.75);
      pan.connect(this.reverbInput);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = airHarmonics[i];

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(0.011, t0 + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.15 + Math.random() * 0.55);

      osc.connect(env);
      env.connect(pan);
      osc.start(t0);
      osc.stop(t0 + 1.75);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
