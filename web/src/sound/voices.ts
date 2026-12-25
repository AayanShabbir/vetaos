/* Three soft tones, each under 120 ms: needs you, failed, done. Made from short sines. No files. */

export type SoundName = 'alert' | 'refuse' | 'done';

interface Desk {
  ctx: BaseAudioContext;
  out: AudioNode;
  /** Context time the sound starts. */
  at: number;
}

const SILENCE = 0.0001;

/** One sine with a short straight rise and an exponential fall to silence. */
function tone(desk: Desk, { hz, peak, attack, fall }: { hz: number; peak: number; attack: number; fall: number }) {
  const { ctx, out, at } = desk;
  const gain = ctx.createGain();
  const end = at + attack + fall;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(SILENCE, end);
  gain.connect(out);
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(hz, at);
  osc.connect(gain);
  osc.start(at);
  osc.stop(end);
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
  alert: {
    label: 'Alert',
    length: 0.1,
    sign: 'A mark and a word in the alert row',
    play: (desk) => tone(desk, { hz: 440, peak: 0.03, attack: 0.004, fall: 0.09 }),
  },
  refuse: {
    label: 'Refuse',
    length: 0.11,
    sign: 'The reason is written beside the control',
    play: (desk) => tone(desk, { hz: 220, peak: 0.035, attack: 0.003, fall: 0.1 }),
  },
  done: {
    label: 'Done',
    length: 0.11,
    sign: 'The task turns to "done"',
    play: (desk) => tone(desk, { hz: 660, peak: 0.025, attack: 0.004, fall: 0.1 }),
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
