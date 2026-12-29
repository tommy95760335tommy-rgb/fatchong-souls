/**
 * Procedural Dark Souls-inspired Web Audio Synthesizer.
 * Zero external audio files needed — crisp sword whooshes, metallic impacts,
 * chinchilla dust-bath roll swoosh, bonfire crackle, ambient wind, estus chime,
 * and deep cathedral ceremonial bells.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private ambientStarted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.42;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.0);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.ambientStarted && this.ctx && this.masterGain) {
      this.ambientStarted = true;
      this.startAmbientWind();
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private startAmbientWind(): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 210;
    filter.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.09;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }

  public playSwordSwing(heavy = false): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 480 : 880, now);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 120 : 210, now + (heavy ? 0.34 : 0.22));
    filter.Q.value = 2.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.55 : 0.36, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.36 : 0.24));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.4);
  }

  public playHitImpact(heavy = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // 1. Deep meaty sub-bass punch (greatsword weight!)
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(heavy ? 118 : 155, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + (heavy ? 0.30 : 0.18));

    const gOsc = this.ctx.createGain();
    gOsc.gain.setValueAtTime(heavy ? 1.05 : 0.72, now);
    gOsc.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.32 : 0.20));

    osc.connect(gOsc);
    gOsc.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.34);

    // 2. Crunchy mid-band armor/flesh cleave transient
    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.noiseBuffer;
    const bpMid = this.ctx.createBiquadFilter();
    bpMid.type = 'bandpass';
    bpMid.frequency.setValueAtTime(heavy ? 720 : 980, now);
    bpMid.frequency.exponentialRampToValueAtTime(260, now + (heavy ? 0.20 : 0.12));
    bpMid.Q.value = 1.4;
    const gMid = this.ctx.createGain();
    gMid.gain.setValueAtTime(heavy ? 0.78 : 0.48, now);
    gMid.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.22 : 0.14));
    crunch.connect(bpMid);
    bpMid.connect(gMid);
    gMid.connect(this.masterGain);
    crunch.start(now);
    crunch.stop(now + 0.24);

    // 3. Sharp metallic blade-on-iron clang harmonics
    const clangFreqs = heavy ? [920, 1860, 2940] : [1320, 2480];
    for (const f of clangFreqs) {
      const mOsc = this.ctx.createOscillator();
      mOsc.type = 'sawtooth';
      mOsc.frequency.setValueAtTime(f, now);
      mOsc.frequency.exponentialRampToValueAtTime(f * 0.84, now + (heavy ? 0.19 : 0.12));
      const mGain = this.ctx.createGain();
      mGain.gain.setValueAtTime(heavy ? 0.11 : 0.075, now);
      mGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.20 : 0.13));
      mOsc.connect(mGain);
      mGain.connect(this.masterGain);
      mOsc.start(now);
      mOsc.stop(now + 0.22);
    }
  }

  public playGuardClang(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [640, 1280, 1920]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.25);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  public playDustRoll(): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(340, now);
    lp.frequency.linearRampToValueAtTime(620, now + 0.16);
    lp.frequency.exponentialRampToValueAtTime(160, now + 0.38);
    lp.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.42);
  }

  public playEstusDrink(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.075;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  public playCeremonyBell(type: 'bonfire' | 'died' | 'victory'): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs =
      type === 'died'
        ? [110, 146.83, 103.83]
        : type === 'bonfire'
          ? [220, 329.63, 440, 659.25]
          : [196, 293.66, 392, 587.33, 783.99];
    freqs.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = type === 'died' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      if (type === 'died') {
        osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 2.2);
      }
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = type === 'died' ? 420 : 1800;

      const gain = this.ctx.createGain();
      const peak = (type === 'died' ? 0.22 : 0.24) / (1 + i * 0.35);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + (type === 'died' ? 2.4 : 2.8));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 2.9);
    });
  }

  public playEmberBlast(): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.55);
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.6, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(g1);
    g1.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.6);

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.65);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.5, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    n.connect(lp);
    lp.connect(g2);
    g2.connect(this.masterGain);
    n.start(now);
    n.stop(now + 0.7);
  }

  /** Crisp ringing metallic deflect + volcanic ash chime on Perfect Guard / Parry */
  public playPerfectGuard(isBuckler = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = isBuckler ? [980, 1480, 2220, 3180] : [820, 1240, 1980, 2760];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, now + 0.42);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24 / (1 + idx * 0.35), now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.5);
    });
  }

  /** Iconic Elden Ring golden chime when launching a Guard Counter */
  public playGuardCounterChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [659.25, 987.77, 1318.5];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.03);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.03);
      g.gain.linearRampToValueAtTime(0.22 / (1 + i * 0.3), now + i * 0.03 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.03);
      osc.stop(now + 0.48);
    });
  }

  /** Ethereal shimmering time-slip chime for Perfect Dodge */
  public playPerfectDodge(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  /** Deep resonant Elden Ring posture-break bell + low impact thud */
  public playStanceBreak(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Deep bass thud
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(130, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.55);
    const gSub = this.ctx.createGain();
    gSub.gain.setValueAtTime(0.95, now);
    gSub.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    sub.connect(gSub);
    gSub.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.65);

    // Resonant golden posture break chime
    for (const f of [329.63, 493.88, 659.25]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.85);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.9);
    }
  }

  /** Massive twin-stage Critical Riposte execution sound */
  public playRiposteImpact(): void {
    this.playHitImpact(true);
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime + 0.14;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.45);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.85, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  public playSpellCast(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [740, 1110, 1480];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.025;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.18, t + 0.24);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  public playSmithingAnvil(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const f of [1180, 2140, 3420]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.52);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.56);
    }
  }
}
