import { createLimiter, VOICES, type SoundName } from '../../sound';

export interface Measured {
  /** Lowest and highest sample of each slice, in time order. */
  slices: readonly (readonly [low: number, high: number])[];
  peakDb: number;
  seconds: number;
}

const RATE = 48_000;
const SLICES = 480;

/** Renders one or more sounds, all started together, through the real limiter at full volume. */
export async function measure(names: readonly SoundName[]): Promise<Measured> {
  const seconds = Math.max(...names.map((name) => VOICES[name].length)) + 0.02;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE);
  const limiter = createLimiter(ctx);
  limiter.connect(ctx.destination);
  for (const name of names) VOICES[name].play({ ctx, out: limiter, at: 0 });
  const data = (await ctx.startRendering()).getChannelData(0);
  const size = data.length / SLICES;
  const slices = Array.from({ length: SLICES }, (_, i) => {
    const part = data.subarray(Math.floor(i * size), Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size)));
    return [Math.min(...part), Math.max(...part)] as const;
  });
  const peak = Math.max(...slices.map(([low, high]) => Math.max(-low, high)));
  return { slices, peakDb: 20 * Math.log10(peak), seconds };
}
