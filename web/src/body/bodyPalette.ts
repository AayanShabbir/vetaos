import { CHART_PALETTE } from '../tokens/palette';

/** The scene cannot read CSS variables. The figure is grey; colour on it is always a fact. */
export const BODY_COLORS = {
  /** Nothing recovered yet, and fully recovered. */
  resting: CHART_PALETTE.fleetLatencyMuted,
  full: '#cfd2d5',
  ember: '#e07a3f',
  red: CHART_PALETTE.appleRed,
  line: CHART_PALETTE.ink,
} as const;

/** '#rrggbb' to linear light. */
export function linear(hex: string): [number, number, number] {
  const part = (at: number) => {
    const s = parseInt(hex.slice(at, at + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [part(1), part(3), part(5)];
}
