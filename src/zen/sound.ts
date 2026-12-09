// Zen sound, synthesised with Web Audio only: a cork tap, a soft pentatonic note per
// placement and a very quiet ambient pad. No audio files and no context before a user
// gesture; the context suspends when the tab is hidden and closes on dispose.
const PENTATONIC = [0, 2, 4, 7, 9]; // semitones of a major pentatonic scale
const STEPS = 15;

export function noteStep(placed: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(STEPS - 1, Math.round((placed / total) * (STEPS - 1))));
}

/** A rising pentatonic note; step 0 is A3. */
export function noteFrequency(step: number): number {
  const octave = Math.floor(step / PENTATONIC.length);
  const degree = ((step % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length;
  return 220 * 2 ** ((PENTATONIC[degree] + 12 * octave) / 12);
}

type ContextCtor = typeof AudioContext;

function makeContext(): AudioContext | null {
  const Ctor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: ContextCtor }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export type ZenSound = {
  unlock(): Promise<void>;
  correct(placed: number, total: number): void;
  setMuted(muted: boolean): void;
  dispose(): void;
};

export function createZenSound(opts: { muted: boolean }): ZenSound {
  let muted = opts.muted;
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let padStarted = false;
  let unlocked = false;
  let disposed = false;

  const onVisibility = (): void => {
    if (!ctx || disposed) return;
    if (document.visibilityState === 'hidden') {
      void ctx.suspend().catch(() => {});
    } else if (unlocked && !muted) {
      void ctx.resume().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  function startPad(): void {
    if (!ctx || !master || padStarted) return;
    padStarted = true;
    const now = ctx.currentTime;
    const pad = ctx.createGain();
    pad.gain.setValueAtTime(0.0001, now);
    pad.connect(master);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    filter.Q.value = 0.4;
    filter.connect(pad);
    for (const [frequency, gain, type] of [
      [55, 0.22, 'sine'],
      [82.41, 0.14, 'sine'],
      [110, 0.1, 'triangle'],
      [164.81, 0.05, 'sine'],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency;
      osc.detune.value = frequency * 0.6;
      const level = ctx.createGain();
      level.gain.value = gain;
      osc.connect(level).connect(filter);
      osc.start(now);
    }
    pad.gain.exponentialRampToValueAtTime(0.007, now + 5);
    // A slow swell keeps the pad from sounding like a held test tone.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.002;
    lfo.connect(lfoGain).connect(pad.gain);
    lfo.start(now);
  }

  async function unlock(): Promise<void> {
    if (disposed || muted) return;
    if (!ctx) {
      ctx = makeContext();
      if (!ctx) return;
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);
    }
    try {
      if (ctx.state === 'suspended') await ctx.resume();
    } catch {
      return;
    }
    if (disposed) return;
    unlocked = true;
    startPad();
  }

  function corkTap(now: number): void {
    if (!ctx || !master) return;
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.055));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.16));
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1250;
    band.Q.value = 0.8;
    const grain = ctx.createGain();
    grain.gain.setValueAtTime(0.16, now);
    grain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    source.connect(band).connect(grain).connect(master);
    source.start(now);
    source.stop(now + 0.09);

    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(118, now);
    thump.frequency.exponentialRampToValueAtTime(72, now + 0.11);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.09, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    thump.connect(thumpGain).connect(master);
    thump.start(now);
    thump.stop(now + 0.15);
  }

  function note(frequency: number, now: number): void {
    if (!ctx || !master) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1900;
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(0.05, now + 0.04);
    level.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
    filter.connect(level).connect(master);
    for (const [ratio, detune, type] of [
      [1, -3, 'triangle'],
      [2, 4, 'sine'],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency * ratio;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + 1.6);
    }
  }

  return {
    async unlock() {
      await unlock();
    },
    correct(placed, total) {
      if (muted || disposed) return;
      void unlock().then(() => {
        if (!ctx || muted || disposed) return;
        const now = ctx.currentTime + 0.01;
        corkTap(now);
        note(noteFrequency(noteStep(placed, total)), now + 0.045);
      });
    },
    setMuted(next) {
      muted = next;
      if (!ctx || !master) {
        if (!muted) void unlock();
        return;
      }
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(muted ? 0 : 1, now, 0.04);
      if (!muted) void unlock();
    },
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      const closing = ctx;
      ctx = null;
      master = null;
      if (closing) void closing.close().catch(() => {});
    },
  };
}
