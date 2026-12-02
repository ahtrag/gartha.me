// Every sound in the walk is made here with Web Audio, so there are no files
// to download: footsteps from filtered noise, soft piano-like notes under
// the narration, puzzle clicks and thuds, and a quiet pad that changes key
// with each chapter. It starts on the Start button press, since browsers
// only allow audio after a gesture.

export type Surface = "ground" | "stone" | "wood";

export interface Sound {
  setMuted(muted: boolean): void;
  readonly muted: boolean;
  step(surface: Surface): void;
  note(freq: number, opts?: { gain?: number; length?: number; delay?: number }): void;
  arpeggio(freqs: number[], gap?: number): void;
  chime(): void;
  clunk(): void;
  scrape(): void;
  thud(): void;
  rumble(): void;
  pad(chord: number[]): void;
  dispose(): void;
}

const silent: Sound = {
  setMuted() {},
  muted: true,
  step() {},
  note() {},
  arpeggio() {},
  chime() {},
  clunk() {},
  scrape() {},
  thud() {},
  rumble() {},
  pad() {},
  dispose() {},
};

export function createSound(startMuted: boolean): Sound {
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return silent;
  const ctx = new Ctx();
  void ctx.resume();

  const master = ctx.createGain();
  master.gain.value = startMuted ? 0 : 0.9;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  let muted = startMuted;

  // A second of white noise, reused for every noisy sound.
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const burst = (opts: {
    type: BiquadFilterType;
    freq: number;
    q?: number;
    gain: number;
    attack?: number;
    decay: number;
    sweepTo?: number;
    delay?: number;
  }) => {
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = opts.type;
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.decay);
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(opts.gain, t + (opts.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + (opts.attack ?? 0.004) + opts.decay);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + opts.decay + 0.1);
  };

  const tone = (
    freq: number,
    opts: { type?: OscillatorType; gain: number; length: number; delay?: number; drop?: number },
  ) => {
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = opts.type ?? "sine";
    o.frequency.setValueAtTime(freq, t);
    if (opts.drop) o.frequency.exponentialRampToValueAtTime(freq * opts.drop, t + opts.length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(opts.gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.length);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + opts.length + 0.05);
  };

  // The pad: four soft voices that glide to each new chord.
  const padBus = ctx.createGain();
  padBus.gain.value = 0;
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.value = 700;
  padBus.connect(padFilter).connect(master);
  const voices = [0, 1, 2, 3].map((i) => {
    const o = ctx.createOscillator();
    o.type = i % 2 ? "triangle" : "sine";
    o.detune.value = (i - 1.5) * 4;
    const g = ctx.createGain();
    g.gain.value = i === 0 ? 0.05 : 0.03;
    o.connect(g).connect(padBus);
    o.start();
    return o;
  });
  let padOn = false;

  return {
    get muted() {
      return muted;
    },
    setMuted(m) {
      muted = m;
      master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.08);
      if (!m) void ctx.resume();
    },
    step(surface) {
      if (surface === "wood") {
        tone(140 + Math.random() * 20, { gain: 0.05, length: 0.09, drop: 0.6 });
        burst({ type: "bandpass", freq: 700, q: 1.2, gain: 0.05, decay: 0.07 });
      } else if (surface === "stone") {
        burst({
          type: "bandpass",
          freq: 2400 + Math.random() * 600,
          q: 1.6,
          gain: 0.05,
          decay: 0.05,
        });
      } else {
        burst({ type: "lowpass", freq: 1100 + Math.random() * 300, gain: 0.07, decay: 0.08 });
      }
    },
    note(freq, opts = {}) {
      const gain = opts.gain ?? 0.08;
      const length = opts.length ?? 2.6;
      tone(freq, { gain, length, delay: opts.delay });
      tone(freq * 2, {
        type: "triangle",
        gain: gain * 0.18,
        length: length * 0.5,
        delay: opts.delay,
      });
    },
    arpeggio(freqs, gap = 0.12) {
      freqs.forEach((f, i) => this.note(f, { gain: 0.07, length: 2.2, delay: i * gap }));
    },
    chime() {
      this.note(880, { gain: 0.06, length: 1.4 });
      this.note(1318.5, { gain: 0.04, length: 1.6, delay: 0.08 });
    },
    clunk() {
      tone(110, { gain: 0.12, length: 0.18, drop: 0.5 });
      burst({ type: "highpass", freq: 3000, gain: 0.04, decay: 0.03, delay: 0.02 });
    },
    scrape() {
      burst({
        type: "bandpass",
        freq: 500,
        q: 2,
        gain: 0.09,
        attack: 0.03,
        decay: 0.22,
        sweepTo: 900,
      });
    },
    thud() {
      tone(90, { gain: 0.2, length: 0.35, drop: 0.45 });
      burst({ type: "lowpass", freq: 400, gain: 0.12, decay: 0.25 });
    },
    rumble() {
      burst({ type: "lowpass", freq: 260, gain: 0.25, attack: 0.08, decay: 1.6 });
      for (let i = 0; i < 4; i++) {
        tone(70 + Math.random() * 40, {
          gain: 0.08,
          length: 0.3,
          drop: 0.5,
          delay: 0.25 + i * 0.32,
        });
      }
    },
    pad(chord) {
      const t = ctx.currentTime;
      voices.forEach((o, i) => {
        const f = chord[i % chord.length] as number;
        o.frequency.setTargetAtTime(i === 0 ? f / 2 : f, t, padOn ? 1.6 : 0.01);
      });
      if (!padOn) {
        padOn = true;
        padBus.gain.setTargetAtTime(0.6, t, 3);
      }
    },
    dispose() {
      void ctx.close();
    },
  };
}
