import { useEffect, useRef } from 'react';
import { useSkinKey } from './hooks';

const VARIABLES = {
  panel: '--hv-surface',
  raised: '--hv-panel-elevated',
  line: '--hv-edge-dim',
  strong: '--border-hairline-strong',
  ink: '--text-primary',
  second: '--text-secondary',
  low: '--text-tertiary',
  hot: '--apple-blue-label',
  amber: '--hv-status-attention',
  red: '--hv-status-offline',
} as const;

/** `glow` is true inside a hero panel only. */
export type Ink = Record<keyof typeof VARIABLES, string> & { glow: boolean };

export function readInk(element: Element): Ink {
  const style = getComputedStyle(element);
  const read = (variable: string) => style.getPropertyValue(variable).trim();
  const colors = Object.fromEntries(
    Object.entries(VARIABLES).map(([name, variable]) => [name, read(variable)]),
  ) as Record<keyof typeof VARIABLES, string>;
  return { ...colors, glow: read('--deck-glow') !== '' };
}

export type Draw = (context: CanvasRenderingContext2D, ink: Ink, ratio: number) => void;

/** Sizes the bitmap to device pixels and clears it. One unit stays one CSS pixel. */
export function prepare(canvas: HTMLCanvasElement, width: number, height: number) {
  const context = canvas.getContext('2d');
  if (!context) return null;
  const ratio = window.devicePixelRatio || 1;
  const wide = Math.max(1, Math.round(width * ratio));
  const high = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== wide) canvas.width = wide;
  if (canvas.height !== high) canvas.height = high;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  return { context, ink: readInk(canvas), ratio };
}

/** Draws once, and again only when the picture, its size or the skin changes. Keep `draw` memoised. */
export function useCanvas(width: number, height: number, draw: Draw) {
  const ref = useRef<HTMLCanvasElement>(null);
  const skin = useSkinKey();
  useEffect(() => {
    if (!ref.current) return;
    const ready = prepare(ref.current, width, height);
    if (ready) draw(ready.context, ready.ink, ready.ratio);
  }, [width, height, draw, skin]);
  return ref;
}
