import { clamp } from '../core/SeededRng';

export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private underwaterFilter: BiquadFilterNode | null = null;
  private ambienceGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public muted = false;
  private unlocked = false;
  private reelClickTimer = 0;
  private dragClickTimer = 0;
  private birdTimer = 4.5;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.unlocked = true;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;

      this.underwaterFilter = this.ctx.createBiquadFilter();
      this.underwaterFilter.type = 'lowpass';
      this.underwaterFilter.frequency.value = 20000;
      this.underwaterFilter.Q.value = 0.8;

      this.underwaterFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Build seamless 4-second filtered pink-ish noise buffer once
      const sr = this.ctx.sampleRate;
      const len = sr * 4;
      this.noiseBuffer = this.ctx.createBuffer(2, len, sr);
      for (let ch = 0; ch < 2; ch++) {
        const data = this.noiseBuffer.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          data[i] = (b0 + b1 + b2 + white * 0.08) * 0.65;
        }
        // Equal-power crossfade tail over head for seamless looping (threejs-weather rule!)
        const fade = Math.floor(sr * 0.25);
        for (let i = 0; i < fade; i++) {
          const t = i / fade;
          const tail = data[len - fade + i];
          data[i] = data[i] * Math.sin(t * Math.PI * 0.5) + tail * Math.cos(t * Math.PI * 0.5);
        }
      }

      this.startAmbienceBeds();
    } catch {
      // AudioContext unavailable
    }
  }

  private startAmbienceBeds(): void {
    if (!this.ctx || !this.noiseBuffer || !this.underwaterFilter) return;

    // 1. Gentle lake shore lapping water bed
    const waterSrc = this.ctx.createBufferSource();
    waterSrc.buffer = this.noiseBuffer;
    waterSrc.loop = true;
    const waterFilter = this.ctx.createBiquadFilter();
    waterFilter.type = 'bandpass';
    waterFilter.frequency.value = 340;
    waterFilter.Q.value = 0.9;
    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.gain.value = 0.14;
    waterSrc.connect(waterFilter).connect(this.ambienceGain).connect(this.underwaterFilter);
    waterSrc.start();

    // 2. Alpine pine wind bed
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 1.4;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.05;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.underwaterFilter);
    windSrc.start();

    // 3. Rain on lake surface bed (gain modulated smoothly by rain density)
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = this.noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1350;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.0;
    rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.underwaterFilter);
    rainSrc.start();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.05);
    }
  }

  public playCastWhoosh(power: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.6;
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(1450 + power * 850, now + 0.16);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.36);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24 + power * 0.18, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    src.connect(filter).connect(gain).connect(this.underwaterFilter);
    src.start(now);
    src.stop(now + 0.42);
  }

  public playSplash(strength: number, size: 'lure' | 'fish' | 'bigFish'): void {
    if (!this.ctx || !this.noiseBuffer || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = size === 'bigFish' ? 0.95 : size === 'fish' ? 0.62 : 0.32;

    // Water burst noise
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(size === 'lure' ? 920 : 620, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + dur);
    filter.Q.value = 0.8;

    const gain = this.ctx.createGain();
    const peak = clamp((size === 'bigFish' ? 0.58 : size === 'fish' ? 0.42 : 0.25) * strength, 0.1, 0.72);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(gain).connect(this.underwaterFilter);
    src.start(now);
    src.stop(now + dur + 0.04);

    // Acoustic water "plop" cavity bubble tone
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = size === 'bigFish' ? 140 : size === 'fish' ? 210 : 340;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 2.15, now + 0.09);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(peak * 0.42, now + 0.015);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(oscGain).connect(this.underwaterFilter);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playBiteAlert(intense: boolean): void {
    if (!this.ctx || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(intense ? 560 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(intense ? 880 : 460, now + 0.12);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(intense ? 0.22 : 0.1, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(g).connect(this.underwaterFilter);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playHookset(): void {
    if (!this.ctx || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g).connect(this.underwaterFilter);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playLineSnap(): void {
    if (!this.ctx || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1600, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.underwaterFilter);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playCatchFanfare(rarity: 'comum' | 'trofeu' | 'lendario'): void {
    if (!this.ctx || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const notes =
      rarity === 'lendario'
        ? [392, 493.88, 587.33, 783.99, 987.77]
        : rarity === 'trofeu'
          ? [392, 493.88, 587.33, 783.99]
          : [349.23, 440, 523.25];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.underwaterFilter) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      const t0 = now + idx * 0.085;
      osc.frequency.setValueAtTime(freq, t0);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.14, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.65);
      osc.connect(g).connect(this.underwaterFilter);
      osc.start(t0);
      osc.stop(t0 + 0.68);
    });
  }

  public playThunder(gainVal: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(185, now);
    filter.frequency.exponentialRampToValueAtTime(52, now + 2.8);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(clamp(gainVal * 0.65, 0.15, 0.7), now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 3.1);

    src.connect(filter).connect(g).connect(this.underwaterFilter);
    src.start(now);
    src.stop(now + 3.2);
  }

  private playReelTick(isDragScream: boolean, intensity: number): void {
    if (!this.ctx || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isDragScream ? 'square' : 'triangle';
    const baseFreq = isDragScream ? 2100 + intensity * 1200 : 1200;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.6, now + 0.018);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isDragScream ? 0.075 : 0.028, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.02);

    osc.connect(g).connect(this.underwaterFilter);
    osc.start(now);
    osc.stop(now + 0.022);
  }

  private playAmbientBirdOrCricket(isNight: boolean): void {
    if (!this.ctx || !this.underwaterFilter || this.muted) return;
    const now = this.ctx.currentTime;
    if (isNight) {
      // Soft nocturnal cricket chirp
      for (let i = 0; i < 3; i++) {
        const t0 = now + i * 0.07;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(4200, t0);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.016, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.045);
        osc.connect(g).connect(this.underwaterFilter);
        osc.start(t0);
        osc.stop(t0 + 0.05);
      }
    } else {
      // Distant alpine songbird whistle
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      const f0 = 2200 + Math.random() * 900;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.24, now + 0.11);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.92, now + 0.24);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.024, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(g).connect(this.underwaterFilter);
      osc.start(now);
      osc.stop(now + 0.28);
    }
  }

  public update(params: {
    dt: number;
    windStrength: number;
    rainDensity: number;
    reelSpeed: number;
    dragSlipSpeed: number;
    isUnderwater: boolean;
    isNight: boolean;
  }): void {
    if (!this.ctx || !this.unlocked) return;
    const now = this.ctx.currentTime;

    // Underwater acoustic low-pass submersion
    if (this.underwaterFilter) {
      const targetFreq = params.isUnderwater ? 480 : 18500;
      this.underwaterFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);
    }

    if (this.windGain && this.windFilter) {
      this.windGain.gain.setTargetAtTime(0.03 + params.windStrength * 0.08, now, 0.2);
      this.windFilter.frequency.setTargetAtTime(340 + params.windStrength * 340, now, 0.2);
    }

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(params.rainDensity * 0.24, now, 0.2);
    }

    // Mechanical reel ticks when player retrieves
    if (params.reelSpeed > 0.1) {
      this.reelClickTimer -= params.dt;
      if (this.reelClickTimer <= 0) {
        this.playReelTick(false, params.reelSpeed);
        this.reelClickTimer = clamp(0.11 / Math.max(0.4, params.reelSpeed), 0.04, 0.14);
      }
    }

    // Iconic spinning-reel DRAG SCREAM when fish pulls line!
    if (params.dragSlipSpeed > 0.12) {
      this.dragClickTimer -= params.dt;
      if (this.dragClickTimer <= 0) {
        this.playReelTick(true, params.dragSlipSpeed);
        this.dragClickTimer = clamp(0.032 / Math.max(0.35, params.dragSlipSpeed), 0.015, 0.048);
      }
    }

    // Occasional natural birds / crickets when not storming
    if (!params.isUnderwater && params.rainDensity < 0.4) {
      this.birdTimer -= params.dt;
      if (this.birdTimer <= 0) {
        this.playAmbientBirdOrCricket(params.isNight);
        this.birdTimer = 5.5 + Math.random() * 8.5;
      }
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
