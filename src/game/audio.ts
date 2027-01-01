export class RaceAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;
  private lastGear = 1;
  private shiftDip = 0;

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.28;
      this.masterGain.connect(this.ctx.destination);

      // Rich multi-harmonic engine synth with low sub-rumble + aggressive sawtooth upper
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 320;
      this.engineFilter.Q.value = 2.2;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 62;

      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 124;

      this.engineSub = this.ctx.createOscillator();
      this.engineSub.type = 'sine';
      this.engineSub.frequency.value = 31;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineSub.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc1.start();
      this.engineOsc2.start();
      this.engineSub.start();

      // Filtered noise buffer for tyre screech & nitro/turbo whoosh
      const bufSize = this.ctx.sampleRate * 1.5;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const screechSrc = this.ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechFilter = this.ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1520;
      screechFilter.Q.value = 5.5;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSrc.connect(screechFilter);
      screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSrc.start();

      const nitroSrc = this.ctx.createBufferSource();
      nitroSrc.buffer = noiseBuf;
      nitroSrc.loop = true;
      const nitroFilter = this.ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 480;
      nitroFilter.Q.value = 1.0;
      this.nitroGain = this.ctx.createGain();
      this.nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.masterGain);
      nitroSrc.start();

      this.unlocked = true;
    } catch {
      // Audio unavailable
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.28, this.ctx.currentTime, 0.04);
    }
  }

  updateTelemetry(
    active: boolean,
    rpmNormalized: number,
    gear: number,
    drifting: boolean,
    boosting: boolean,
    inTunnel: boolean,
    body?: string,
  ): void {
    if (
      !this.unlocked ||
      !this.ctx ||
      !this.engineGain ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineSub ||
      !this.engineFilter
    ) {
      return;
    }
    const t = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, t, 0.06);
      this.nitroGain?.gain.setTargetAtTime(0, t, 0.06);
      return;
    }

    // Trigger crisp exhaust upshift/downshift burble
    if (gear !== this.lastGear) {
      if (gear > this.lastGear) {
        this.shiftDip = 0.09;
        this.playTone(body === 'bmw_m4_csl' ? 88 : body === 'supra_mk5' ? 68 : 72, 0.075, 'sawtooth', 0.14);
      } else {
        this.playTone(body === 'bmw_m4_csl' ? 158 : 135, 0.09, 'triangle', 0.1);
      }
      this.lastGear = gear;
    }
    if (this.shiftDip > 0) this.shiftDip = Math.max(0, this.shiftDip - 0.05);

    const r = Math.max(0.08, Math.min(1.15, rpmNormalized));
    const isSupra = body === 'supra_mk5';
    const isM4 = body === 'bmw_m4_csl';
    const baseFreq = isSupra
      ? 54 + r * 168 + (boosting ? 30 : 0)
      : isM4
        ? 62 + r * 188 + (boosting ? 26 : 0)
        : 46 + r * 142 + (boosting ? 24 : 0);

    this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.032);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * (isSupra ? 1.5 : isM4 ? 2.02 : 1.99), t, 0.032);
    this.engineSub.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.035);

    // Richer resonant filter inside tunnel acoustics + turbo bark on Supra/M4
    const cutoff =
      (inTunnel ? 440 : 280) +
      r * (inTunnel ? 1150 : isM4 ? 1020 : isSupra ? 940 : 820) +
      (boosting ? 460 : 0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, t, 0.05);
    this.engineFilter.Q.setTargetAtTime(inTunnel ? 4.8 : isM4 ? 3.2 : isSupra ? 2.7 : 2.1, t, 0.08);

    const dipScale = this.shiftDip > 0 ? 0.35 : 1.0;
    const gainTarget = (0.085 + r * 0.13) * (inTunnel ? 1.25 : 1.0) * dipScale;
    this.engineGain.gain.setTargetAtTime(gainTarget, t, 0.04);

    this.screechGain?.gain.setTargetAtTime(drifting ? 0.095 : 0, t, 0.05);
    this.nitroGain?.gain.setTargetAtTime(boosting ? 0.24 : isSupra && r > 0.72 ? 0.07 : 0, t, 0.05);
  }

  playTone(freq: number, duration: number, type: OscillatorType = 'triangle', volume = 0.22): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playCountdown(go: boolean): void {
    if (go) {
      this.playTone(880, 0.36, 'triangle', 0.3);
      this.playTone(1174, 0.36, 'sine', 0.18);
    } else {
      this.playTone(440, 0.16, 'triangle', 0.25);
    }
  }

  playBoostPad(): void {
    this.playTone(520, 0.16, 'sawtooth', 0.12);
    this.playTone(780, 0.22, 'triangle', 0.14);
  }

  playBump(): void {
    this.playTone(90, 0.15, 'square', 0.22);
    this.playTone(1800, 0.07, 'sawtooth', 0.05);
  }

  playLap(finalLap: boolean): void {
    this.playTone(587, 0.12, 'triangle', 0.24);
    setTimeout(() => this.playTone(880, 0.2, 'triangle', 0.22), 95);
    if (finalLap) {
      setTimeout(() => this.playTone(1174, 0.32, 'triangle', 0.24), 190);
    }
  }

  playHorn(body: string = 'coupe'): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (body === 'truck' || body === 'bus') {
      // Deep Indian highway air horn chord
      this.playTone(body === 'bus' ? 165 : 185, 0.42, 'sawtooth', 0.24);
      this.playTone(body === 'bus' ? 208 : 233, 0.42, 'sawtooth', 0.22);
      this.playTone(body === 'bus' ? 247 : 277, 0.42, 'triangle', 0.16);
    } else if (body === 'auto') {
      // Snappy double-beep auto rickshaw horn
      this.playTone(540, 0.12, 'sawtooth', 0.18);
      setTimeout(() => this.playTone(560, 0.14, 'sawtooth', 0.18), 140);
    } else if (body === 'motorcycle' || body === 'scooter') {
      // Crisp two-wheeler horn chirp
      this.playTone(body === 'scooter' ? 620 : 680, 0.15, 'square', 0.1);
    } else if (body === 'tractor') {
      // Low nasal farm tractor horn
      this.playTone(210, 0.34, 'sawtooth', 0.18);
    } else {
      // Classic dual-tone car horn
      this.playTone(415, 0.28, 'sawtooth', 0.16);
      this.playTone(523, 0.28, 'sawtooth', 0.14);
    }
  }

  playMissionComplete(): void {
    this.unlock();
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => setTimeout(() => this.playTone(n, 0.26, 'triangle', 0.22), i * 95));
  }

  playCoinPickup(): void {
    this.unlock();
    this.playTone(988, 0.1, 'sine', 0.2);
    setTimeout(() => this.playTone(1319, 0.18, 'triangle', 0.22), 65);
  }

  playPlaceProp(removed = false): void {
    this.unlock();
    if (removed) {
      this.playTone(220, 0.09, 'triangle', 0.14);
      setTimeout(() => this.playTone(155, 0.11, 'sine', 0.12), 45);
    } else {
      this.playTone(160, 0.07, 'triangle', 0.18);
      setTimeout(() => this.playTone(320, 0.09, 'sine', 0.14), 40);
    }
  }

  playFinish(): void {
    this.playMissionComplete();
  }

  dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.engineSub?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
  }
}
