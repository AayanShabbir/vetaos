/** Where things stand on the canvas, in CSS pixels. The scene draws the bars, the page writes the words. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BodyLayout {
  recovered: Box;
  strain: Box;
  /** How far from the middle the label sits, and the farthest its outer edge may go. */
  labelGap: number;
  labelEnd: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function bodyLayout(width: number, height: number): BodyLayout {
  const barWidth = Math.round(clamp(height * 0.075, 28, 96));
  const tall = Math.round(height * 0.66);
  const y = Math.round(height * 0.19);
  const middle = Math.round(width / 2);
  const reach = Math.round(Math.min(height * 0.6, width / 2 - 24 - barWidth / 2));
  return {
    recovered: { x: middle - reach - Math.round(barWidth / 2), y, width: barWidth, height: tall },
    strain: { x: middle + reach - Math.round(barWidth / 2), y, width: barWidth, height: tall },
    labelGap: Math.round(height * 0.2),
    labelEnd: Math.max(width * 0.3, reach - Math.round(barWidth / 2) - 16),
  };
}

const RUNGS = 72;

/** Heights of the rungs, 0..1, closer together toward the bottom. The scale itself stays linear. */
export const rungs = (): number[] =>
  Array.from({ length: RUNGS + 1 }, (_, i) => {
    const u = i / RUNGS;
    return u * (0.42 + 0.58 * u);
  });
