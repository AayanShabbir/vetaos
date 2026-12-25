/* The sounds, made from filtered noise, short sines and detuned pairs. No files. */

export type SoundName =
  | 'tick'
  | 'confirm'
  | 'refuse'
  | 'draw'
  | 'alert'
  | 'done'
  | 'listenOpen'
  | 'listenClose'
  | 'powerUp';

interface Desk {
  ctx: BaseAudioContext;
  out: AudioNode;
  /** Context time the sound starts. */
  at: number;
}

interface Envelope {
  /** Seconds after the start of the sound. */
  from?: number;
  peak: number;
  attack: number;
  /** Time to fall to silence after the attack. */
  fall: number;
}

const SILENCE = 0.0001;

/** Rises in a straight line and falls like a struck object. Returns the gain to play into and its end time. */
function shape({ ctx, out, at }: Desk, { from = 0, peak, attack, fall }: Envelope) {
  const gain = ctx.createGain();
  const start = at + from;
  const end = start + attack + fall;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + attack);
  gain.gain.exponentialRampToValueAtTime(SILENCE, end);
  gain.connect(out);
  return { gain, start, end };
}

/** One sine, or a detuned pair when `spread` (Hz) is given. `to` glides the pitch over the sound. */
function tone(desk: Desk, env: Envelope & { hz: number; to?: number; spread?: number; type?: OscillatorType }) {
  const { gain, start, end } = shape(desk, env);
  for (const shift of env.spread ? [-env.spread / 2, env.spread / 2] : [0]) {
    const osc = desk.ctx.createOscillator();
    osc.type = env.type ?? 'sine';
    osc.frequency.setValueAtTime(env.hz + shift, start);
    if (env.to) osc.frequency.exponentialRampToValueAtTime(env.to + shift, end);
    osc.connect(gain);
    osc.start(start);
    osc.stop(end);
  }
}

const noiseOf = new WeakMap<BaseAudioContext, AudioBuffer>();

/** One second of white noise, made once for each context. */
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const kept = noiseOf.get(ctx);
  if (kept) return kept;
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  noiseOf.set(ctx, buffer);
  return buffer;
}

function noise(desk: Desk, env: Envelope & { filter: BiquadFilterType; hz: number; to?: number; q?: number }) {
  const { gain, start, end } = shape(desk, env);
  const source = desk.ctx.createBufferSource();
  source.buffer = noiseBuffer(desk.ctx);
  source.loop = true;
  const filter = desk.ctx.createBiquadFilter();
  filter.type = env.filter;
  filter.Q.setValueAtTime(env.q ?? 1, start);
  filter.frequency.setValueAtTime(env.hz, start);
  if (env.to) filter.frequency.exponentialRampToValueAtTime(env.to, end);
  source.connect(filter).connect(gain);
  // A different place in the noise each time, so repeats are not identical.
  source.start(start, Math.random() * 0.9);
  source.stop(end);
}

export interface Voice {
  label: string;
  /** Seconds until it is silent. */
  length: number;
  /** What the owner sees at the same moment. A sound never says something alone. */
  sign: string;
  play: (desk: Desk) => void;
}

export const VOICES: Record<SoundName, Voice> = {
  tick: {
    label: 'Focus tick',
    length: 0.035,
    sign: 'The focus line moves',
    play: (desk) => {
      noise(desk, { filter: 'bandpass', hz: 3400, q: 2.5, peak: 0.11, attack: 0.001, fall: 0.012 });
      tone(desk, { hz: 1760, peak: 0.016, attack: 0.001, fall: 0.03 });
    },
  },
  confirm: {
    label: 'Confirm',
    length: 0.19,
    sign: 'The button answers and its state word changes',
    play: (desk) => {
      noise(desk, { filter: 'bandpass', hz: 1800, q: 1.2, peak: 0.09, attack: 0.001, fall: 0.018 });
      tone(desk, { hz: 440, spread: 2, peak: 0.024, attack: 0.003, fall: 0.09 });
      tone(desk, { from: 0.055, hz: 660, spread: 3, peak: 0.026, attack: 0.003, fall: 0.13 });
    },
  },
  refuse: {
    label: 'Refuse',
    length: 0.2,
    sign: 'The reason is written beside the control',
    play: (desk) => {
      noise(desk, { filter: 'lowpass', hz: 420, to: 120, peak: 0.16, attack: 0.002, fall: 0.07 });
      tone(desk, { hz: 185, to: 164, spread: 11, peak: 0.026, attack: 0.004, fall: 0.19 });
      // The same pair an octave and a fifth up, so that small speakers have something to play.
      tone(desk, { hz: 555, to: 492, spread: 14, peak: 0.03, attack: 0.004, fall: 0.15 });
    },
  },
  draw: {
    label: 'Panel draw',
    length: 0.24,
    sign: 'The panel opens',
    play: (desk) => {
      noise(desk, { filter: 'bandpass', hz: 500, to: 2600, q: 1.6, peak: 0.16, attack: 0.05, fall: 0.17 });
      noise(desk, { from: 0.2, filter: 'bandpass', hz: 2200, q: 2, peak: 0.12, attack: 0.001, fall: 0.02 });
    },
  },
  alert: {
    label: 'Alert',
    length: 0.54,
    sign: 'A mark and a word in the alert row',
    play: (desk) => {
      for (const from of [0, 0.17]) {
        tone(desk, { from, hz: 784, spread: 7, peak: 0.036, attack: 0.004, fall: 0.15 });
        tone(desk, { from, hz: 392, spread: 3, peak: 0.018, attack: 0.004, fall: 0.36 });
      }
    },
  },
  done: {
    label: 'Done',
    length: 0.62,
    sign: 'The task turns to "done"',
    play: (desk) => {
      tone(desk, { hz: 523.25, spread: 1.5, peak: 0.026, attack: 0.004, fall: 0.34 });
      tone(desk, { from: 0.09, hz: 392, spread: 1.5, peak: 0.03, attack: 0.006, fall: 0.52 });
    },
  },
  listenOpen: {
    label: 'Listen open',
    length: 0.17,
    sign: 'The microphone mark and "Listening"',
    play: (desk) => {
      noise(desk, { filter: 'bandpass', hz: 700, to: 2400, q: 1.4, peak: 0.05, attack: 0.02, fall: 0.12 });
      tone(desk, { hz: 440, to: 660, spread: 2, peak: 0.028, attack: 0.012, fall: 0.15 });
    },
  },
  listenClose: {
    label: 'Listen close',
    length: 0.17,
    sign: 'The microphone mark goes out',
    play: (desk) => {
      noise(desk, { filter: 'bandpass', hz: 2400, to: 600, q: 1.4, peak: 0.05, attack: 0.008, fall: 0.12 });
      tone(desk, { hz: 660, to: 440, spread: 2, peak: 0.026, attack: 0.008, fall: 0.15 });
    },
  },
  powerUp: {
    label: 'Power-up hum',
    length: 2.4,
    sign: 'The cold start ends and the app stands there',
    play: (desk) => {
      noise(desk, { filter: 'lowpass', hz: 90, to: 480, peak: 0.07, attack: 0.9, fall: 1.4 });
      // 220 and 330 Hz carry the hum on small speakers, which play almost nothing below 150.
      tone(desk, { hz: 48, to: 55, spread: 0.7, peak: 0.022, attack: 0.8, fall: 1.6 });
      tone(desk, { hz: 96, to: 110, spread: 0.9, peak: 0.014, attack: 0.9, fall: 1.5 });
      tone(desk, { from: 0.15, hz: 192, to: 220, spread: 1.3, peak: 0.02, attack: 0.9, fall: 1.3 });
      tone(desk, { from: 0.3, hz: 288, to: 330, spread: 1.7, peak: 0.01, attack: 0.9, fall: 1.2 });
    },
  },
};

export const SOUND_NAMES = Object.keys(VOICES) as SoundName[];

/** -18 dBFS. */
export const CEILING = 10 ** (-18 / 20);

/**
 * The limiter: a fixed curve that no input can push past the ceiling. A compressor node would react late, differs
 * between browsers and adds its own gain, so it cannot promise a peak.
 */
export function limiterCurve(points = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i += 1) {
    const x = (i / (points - 1)) * 2 - 1;
    curve[i] = CEILING * Math.tanh(x / CEILING);
  }
  return curve;
}

export function createLimiter(ctx: BaseAudioContext): WaveShaperNode {
  const limiter = ctx.createWaveShaper();
  limiter.curve = limiterCurve();
  return limiter;
}
