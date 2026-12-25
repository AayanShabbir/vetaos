import { BODY_ASSETS, type BodyHead } from './bodyAsset';

/** Slope that a full channel stands for. */
export const RELIEF_SLOPE = 0.6;

export interface ReliefMap {
  width: number;
  height: number;
  /** Red and green: slope sideways and upward. Blue: height. 128 is flat. */
  data: Uint8Array<ArrayBuffer>;
}

/**
 * The file holds only height, one grey value for each texel. The shader wants the slope, so it is worked out here, once.
 * `grey` has `step` bytes for each texel. Rows `from` to `to` are written into `out`.
 */
export function slopeRows(
  grey: Uint8Array | Uint8ClampedArray,
  step: number,
  { width, height, density, span }: { width: number; height: number; density: number; span: number },
  out: Uint8Array,
  from = 0,
  to = height,
): void {
  // Height of one grey step, over the 8 texel widths a Sobel kernel adds up, as a share of the full channel.
  const scale = (((2 * span) / 255) * density * 127) / (8 * RELIEF_SLOPE);
  for (let y = from; y < to; y += 1) {
    const up = Math.max(0, y - 1) * width;
    const here = y * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x += 1) {
      const l = Math.max(0, x - 1);
      const r = Math.min(width - 1, x + 1);
      // The eight around it, row by row. Plain names: this runs four million times.
      const a = grey[(up + l) * step]!;
      const b = grey[(up + x) * step]!;
      const c = grey[(up + r) * step]!;
      const d = grey[(here + l) * step]!;
      const f = grey[(here + r) * step]!;
      const g = grey[(down + l) * step]!;
      const h = grey[(down + x) * step]!;
      const i = grey[(down + r) * step]!;
      const at = (here + x) * 4;
      out[at] = level(128 + (c + 2 * f + i - a - 2 * d - g) * scale);
      out[at + 1] = level(128 + (a + 2 * b + c - g - 2 * h - i) * scale);
      out[at + 2] = grey[(here + x) * step]!;
      out[at + 3] = 255;
    }
  }
}

const level = (value: number) => Math.max(1, Math.min(255, Math.round(value)));

/** Reads the picture and turns it into slopes, in slices, so the page never stops for it. */
export async function fetchRelief(head: BodyHead, signal: AbortSignal): Promise<ReliefMap> {
  const { file, width, height, density, span } = head.relief;
  const response = await fetch(BODY_ASSETS + file, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const picture = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  if (picture.width !== width || picture.height !== height) throw new Error(`${file} has the wrong size`);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(picture, 0, 0);
  picture.close();
  const grey = context.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height * 4);
  const SLICE = 160;
  for (let y = 0; y < height; y += SLICE) {
    slopeRows(grey, 4, { width, height, density, span }, data, y, Math.min(height, y + SLICE));
    await new Promise((next) => setTimeout(next));
    signal.throwIfAborted();
  }
  return { width, height, data };
}
