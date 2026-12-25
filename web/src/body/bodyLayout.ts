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
  /** Height of the strip under the feet that holds the label when there is no room beside the figure, else 0. */
  dock: number;
  /** Extra height kept free above the head on a short stage, for the line of words at the top. */
  crown: number;
  /** Rungs of a ladder: fewer on a short one, so they never close up. */
  rungs: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Room beside the strain ladder for the bracket of the usual range. */
const EDGE = 24;
/** The label beside the figure is at least this wide. */
const LABEL = 216;

/** The row of view buttons at the top, with the room around it. */
const TOOLS = 44;
/** Under this width the head would stand between the buttons. */
const NARROW = 480;

/** Text on the stage: 12 px, and larger on a tall stage. Same sum as --hud in the style sheet. */
export const hudSize = (height: number): number => Math.max(12, height * 0.0135);

/** `pulse`: a line of words stands above the head as well. */
export function bodyLayout(width: number, height: number, pulse = false): BodyLayout {
  const text = hudSize(height);
  const barWidth = Math.round(clamp(height * 0.075, 28, 96));
  const reach = Math.round(Math.min(Math.max(height * 0.6, 250), width / 2 - EDGE - barWidth / 2));
  const labelGap = Math.round(height * 0.2);
  const labelEnd = reach - Math.round(barWidth / 2) - 16;
  const dock = labelEnd - labelGap < LABEL * (text / 12) ? Math.round(text * 5) : 0;
  const free = height - dock;
  // On a short stage the buttons and the three lines of words above a ladder still need their room.
  const words = text * 2.7 + Math.max(28, height * 0.03) * 1.15;
  const y = Math.round(Math.max(free * 0.19, TOOLS + words + 12));
  const tall = Math.round(Math.min(free * 0.66, free - y - 16));
  // Between the buttons there is room for the head, but on a narrow stage not for the pulse beside them as well.
  const above = width < NARROW ? TOOLS : 0;
  const line = pulse && dock ? TOOLS + text * 1.35 : text * 2 + 10;
  const middle = Math.round(width / 2);
  return {
    recovered: { x: middle - reach - Math.round(barWidth / 2), y, width: barWidth, height: tall },
    strain: { x: middle + reach - Math.round(barWidth / 2), y, width: barWidth, height: tall },
    labelGap,
    labelEnd,
    dock,
    crown: Math.round(Math.max(above, line - free * 0.05)),
    rungs: 8 * Math.round(clamp(tall / 6.8, 32, 72) / 8),
  };
}

/** Heights of the rungs, 0..1, closer together toward the bottom. The scale itself stays linear. */
export const rungs = (count = 72): number[] =>
  Array.from({ length: count + 1 }, (_, i) => {
    const u = i / count;
    return u * (0.42 + 0.58 * u);
  });
