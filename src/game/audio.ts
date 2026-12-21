class PickleballAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private musicMuted = false;
  private hitSoundEnabled = true;
  private tennisHitAudio: HTMLAudioElement | null = null;

  public setHitSoundEnabled(enabled: boolean) {
    this.hitSoundEnabled = enabled;
  }

  // Thrilling procedural championship music scheduler (124 BPM, D minor sports anthem)
  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicIntensity: 'menu' | 'match' | 'matchpoint' = 'menu';
  private musicGain: GainNode | null = null;
  private musicStarted = false;
  private musicDucked = false;

  public setMuted(muted: boolean) {
    this.muted = muted;
    this.syncMusicGain();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMusicMuted(muted: boolean) {
    this.musicMuted = muted;
    this.syncMusicGain();
  }

  public isMusicMuted(): boolean {
    return this.musicMuted;
  }

  public setDucking(ducked: boolean) {
    this.musicDucked = ducked;
    this.syncMusicGain();
  }

  public setMusicIntensity(level: 'menu' | 'match' | 'matchpoint') {
    this.musicIntensity = level;
    this.syncMusicGain();
  }

  private syncMusicGain() {
    if (!this.musicGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    const baseTarget = this.muted || this.musicMuted
      ? 0.0001
      : this.musicIntensity === 'menu'
      ? 0.10
      : this.musicIntensity === 'matchpoint'
      ? 0.17
      : 0.13;
    const target = this.musicDucked ? Math.max(0.0001, baseTarget * 0.36) : baseTarget;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(target, now, 0.12);
  }

  public unlock() {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.0001;
      this.musicGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.syncMusicGain();
    this.startMusicLoop();
  }

  private startMusicLoop() {
    if (this.musicStarted) return;
    this.musicStarted = true;
    // 124 BPM -> sixteenth note = ~121ms
    const stepMs = (60 / 124 / 4) * 1000;
    this.musicTimer = window.setInterval(() => {
      this.playMusicStep();
    }, stepMs);
  }

  public stopMusicLoop() {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.musicStarted = false;
  }

  private playMusicStep() {
    if (this.muted || this.musicMuted || !this.ctx || !this.musicGain || this.ctx.state !== 'running') {
      return;
    }
    const ctx = this.ctx;
    const out = this.musicGain;
    const now = ctx.currentTime;
    const step = this.musicStep % 64; // 4 bars of 16 steps
    const bar = Math.floor(step / 16); // 0..3 -> Dm, Bb, F, C
    const s = step % 16;
    this.musicStep++;

    const intensity = this.musicIntensity;
    const isPlaying = intensity === 'match' || intensity === 'matchpoint';

    // Chord progression in D minor (heroic athletic progression)
    const bassRoots = [73.42, 58.27, 87.31, 65.41]; // D2, Bb1, F2, C2
    const chordFreqs = [
      [293.66, 349.23, 440.0],  // Dm
      [233.08, 293.66, 349.23], // Bb
      [261.63, 349.23, 440.0],  // F
      [261.63, 329.63, 392.0],  // C
    ];
    const arpNotes = [
      [293.66, 440.0, 523.25, 440.0, 587.33, 523.25, 440.0, 349.23],
      [233.08, 349.23, 440.0, 349.23, 466.16, 440.0, 349.23, 293.66],
      [261.63, 349.23, 440.0, 523.25, 587.33, 523.25, 440.0, 349.23],
      [261.63, 392.0, 440.0, 392.0, 523.25, 440.0, 392.0, 329.63],
    ];

    // 1. Punchy 4-on-the-floor kick drum (driving sports heartbeat!)
    if (s % 4 === 0 || (intensity === 'matchpoint' && s === 14)) {
      const kick = ctx.createOscillator();
      const kGain = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(isPlaying ? 148 : 118, now);
      kick.frequency.exponentialRampToValueAtTime(42, now + 0.11);
      kGain.gain.setValueAtTime(isPlaying ? 0.65 : 0.36, now);
      kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      kick.connect(kGain);
      kGain.connect(out);
      kick.start(now);
      kick.stop(now + 0.19);
    }

    // 2. Crisp offbeat stadium clap / snare on 2 and 4
    if (isPlaying && (s === 4 || s === 12)) {
      const len = Math.floor(ctx.sampleRate * 0.09);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.24));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 1850;
      filt.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(filt);
      filt.connect(g);
      g.connect(out);
      src.start(now);
    }

    // 3. Crisp 16th/8th hi-hat groove
    if (s % 2 === 1 || (isPlaying && s % 4 === 2)) {
      const len = Math.floor(ctx.sampleRate * 0.028);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;
      const g = ctx.createGain();
      const accent = s % 4 === 2 ? 0.12 : 0.055;
      g.gain.setValueAtTime(isPlaying ? accent : accent * 0.5, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      src.connect(hp);
      hp.connect(g);
      g.connect(out);
      src.start(now);
    }

    // 4. Driving syncopated bassline
    if (s === 0 || s === 3 || s === 6 || s === 8 || s === 10 || s === 14) {
      const freq = bassRoots[bar] * (s === 14 ? 1.5 : 1);
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(isPlaying ? 520 : 320, now);
      filt.frequency.exponentialRampToValueAtTime(140, now + 0.17);
      g.gain.setValueAtTime(isPlaying ? 0.28 : 0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(filt);
      filt.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    // 5. Shimmering thrilling sports synth arpeggio (every 8th note)
    if (s % 2 === 0) {
      const noteIdx = s / 2;
      const baseF = arpNotes[bar][noteIdx];
      const freq = intensity === 'matchpoint' ? baseF * 2 : baseF;
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = isPlaying ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      filt.type = 'lowpass';
      filt.frequency.value = isPlaying ? 2800 : 1600;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(isPlaying ? 0.095 : 0.06, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      osc.connect(filt);
      filt.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.22);
    }

    // 6. Heroic stadium brass/pad chord swell at start of each bar
    if (s === 0 && isPlaying) {
      const freqs = chordFreqs[bar];
      freqs.forEach((f) => {
        const osc = ctx.createOscillator();
        const filt = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(900, now);
        filt.frequency.linearRampToValueAtTime(1600, now + 0.35);
        filt.frequency.exponentialRampToValueAtTime(520, now + 1.5);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.042, now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
        osc.connect(filt);
        filt.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 1.6);
      });
    }
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  /** Plays the supplied tennis ball and paddle recording on every contact. */
  public playTennisBallHit(intensity = 0.7, isSoft = false) {
    if (this.muted || !this.hitSoundEnabled) return;
    if (!this.tennisHitAudio) {
      this.tennisHitAudio = new Audio('/tennis-ball-hit.mp3');
      this.tennisHitAudio.preload = 'auto';
    }
    const hit = this.tennisHitAudio.cloneNode() as HTMLAudioElement;
    hit.volume = Math.min(1, Math.max(0.2, intensity)) * (isSoft ? 0.55 : 0.82);
    hit.playbackRate = isSoft ? 0.92 : 1;
    void hit.play().catch(() => undefined);
  }

  /** Harder hollow "tock" when the perforated plastic ball hits acrylic court */
  public playCourtBounce(speed = 6) {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.min(0.45, Math.max(0.08, speed / 22));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const f = 520 + Math.min(200, speed * 12) + Math.random() * 35;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playNetHit() {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bufLen = Math.floor(ctx.sampleRate * 0.09);
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.32));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  public playPointChime() {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.065);
      gain.gain.setValueAtTime(0.001, now + i * 0.065);
      gain.gain.linearRampToValueAtTime(0.11, now + i * 0.065 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.27);
    });
  }

  public playFault() {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.linearRampToValueAtTime(155, now + 0.22);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public playApplause() {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const duration = 1.05;
    const bufLen = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      const t = i / bufLen;
      const env = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * Math.pow(1 - t, 1.35);
      const claps = 0.55 + 0.45 * Math.sin(t * 92 + Math.random() * 2.4);
      data[i] = (Math.random() * 2 - 1) * env * claps;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1150;
    filter.Q.value = 0.78;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  /** Short, varied nonverbal crowd whoops layered over the clap bed. */
  public playCrowdCheer(intensity = 0.72) {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const voices = 5 + Math.floor(Math.random() * 4);
    for (let i = 0; i < voices; i++) {
      const start = now + Math.random() * 0.09;
      const duration = 0.42 + Math.random() * 0.42;
      const root = 285 + Math.random() * 175;
      const voice = ctx.createOscillator();
      const formant = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      voice.type = Math.random() > 0.5 ? 'triangle' : 'sawtooth';
      voice.frequency.setValueAtTime(root, start);
      voice.frequency.linearRampToValueAtTime(root * (1.35 + Math.random() * 0.35), start + duration * 0.42);
      voice.frequency.linearRampToValueAtTime(root * (0.95 + Math.random() * 0.22), start + duration);
      voice.detune.value = (Math.random() - 0.5) * 24;
      formant.type = 'bandpass';
      formant.frequency.value = 680 + Math.random() * 640;
      formant.Q.value = 0.85 + Math.random() * 0.45;
      const peak = intensity * (0.012 + Math.random() * 0.009);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.06 + Math.random() * 0.06);
      gain.gain.setValueAtTime(peak * 0.8, start + duration * 0.48);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      voice.connect(formant);
      formant.connect(gain);
      gain.connect(ctx.destination);
      voice.start(start);
      voice.stop(start + duration + 0.02);
    }
  }

  /** Soft, authentic pea-whistle sound for referee decisions (never piercing/loud) */
  public playWhistle(kind: 'short' | 'double' | 'fault' = 'short') {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const blow = (offset: number, dur: number, pitch: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const g = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(pitch, now + offset);
      osc.frequency.linearRampToValueAtTime(pitch * (kind === 'fault' ? 0.94 : 1.03), now + offset + dur);

      // Gentle pea-whistle trill modulation
      lfo.type = 'sine';
      lfo.frequency.value = 34;
      lfoGain.gain.value = 55;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.linearRampToValueAtTime(gainPeak, now + offset + 0.018);
      g.gain.setValueAtTime(gainPeak * 0.9, now + offset + dur - 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + dur);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + offset);
      lfo.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
      lfo.stop(now + offset + dur + 0.02);
    };

    if (kind === 'double') {
      blow(0, 0.14, 2320, 0.055);
      blow(0.19, 0.22, 2440, 0.06);
    } else if (kind === 'fault') {
      blow(0, 0.24, 2120, 0.052);
    } else {
      blow(0, 0.15, 2280, 0.048);
    }
  }

  public playPurchase() {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [880, 1174.66, 1567.98].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      gain.gain.setValueAtTime(0.001, now + i * 0.055);
      gain.gain.linearRampToValueAtTime(0.11, now + i * 0.055 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.3);
    });
  }
}

export const audio = new PickleballAudio();
