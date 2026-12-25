import type { Draw, Ink } from './canvas';
import type { Reading } from './types';
import { isKnown } from './format';

/** Steps of the heat scale above zero. Few enough to tell apart, and to name in the key. */
export const HEAT_STEPS = 6;

/**
 * From the raised ground through the strong line to full ink: how much of the next stop is in each
 * step. Step 0 is a measured zero: the raised ground, not a gap.
 */
const HEAT_MIX = [0, 0.35, 0.68, 1, 1.35, 1.68, 2] as const;

/** The same shades for the key, which is HTML. */
export const HEAT_CSS = HEAT_MIX.map((amount) =>
  amount <= 1
    ? `color-mix(in srgb, var(--border-hairline-strong) ${amount * 100}%, var(--hv-panel-elevated))`
    : `color-mix(in srgb, var(--text-primary) ${Math.round((amount - 1) * 100)}%, var(--border-hairline-strong))`,
);

/** -1 for a gap, 0 for zero and below, then 1 to HEAT_STEPS. */
export function heatStep(value: Reading | undefined, max: number): number {
  if (!isKnown(value)) return -1;
  if (value <= 0 || !(max > 0)) return 0;
  return Math.min(HEAT_STEPS, Math.max(1, Math.ceil((value / max) * HEAT_STEPS)));
}

function channels(context: CanvasRenderingContext2D, color: string): [number, number, number] {
  // The canvas turns any CSS colour into #rrggbb.
  context.fillStyle = color;
  const hex = String(context.fillStyle);
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

export function heatColors(context: CanvasRenderingContext2D, ink: Ink): string[] {
  const stops = [ink.raised, ink.strong, ink.ink].map((color) => channels(context, color));
  return HEAT_MIX.map((amount) => {
    const leg = amount > 1 ? 1 : 0;
    const [from, to] = [stops[leg]!, stops[leg + 1]!];
    const mixed = from.map((value, index) =>
      Math.round(value + (to[index]! - value) * (amount - leg)),
    );
    return `rgb(${mixed.join(' ')})`;
  });
}

/** The mark for "no reading": a thin dotted line on the bare ground. */
export const drawGap = (
  context: Parameters<Draw>[0],
  ink: Ink,
  x: number,
  y: number,
  width: number,
  height: number,
) => {
  context.fillStyle = ink.strong;
  const line = Math.round(y + height / 2);
  if (width < 6) {
    context.fillRect(Math.round(x + (width - 1) / 2), line, 1, 1);
    return;
  }
  for (let at = Math.ceil(x) + 1; at + 2 <= x + width; at += 5) context.fillRect(at, line, 2, 1);
};
