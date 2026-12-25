import { DOC_COLOR_LITERALS } from '../tokens/docLiterals';
import { CHART_PALETTE } from '../tokens/palette';

/**
 * The scene cannot read CSS variables, so it uses the dark values kept in tokens/palette.ts.
 * The four below have no entry there yet; the report of this part gives the lines to add.
 */
export const BODY_COLORS = {
  ground: '#05070a',
  whiteHot: '#f2fcff',
  ember: '#ff8a4c',
  emberHot: '#ffd0a0',
  ice: DOC_COLOR_LITERALS.focusRing,
  steel: CHART_PALETTE.appleGreen,
  strong: CHART_PALETTE.fleetLatencyMuted,
  line: CHART_PALETTE.grid,
  red: CHART_PALETTE.appleRed,
} as const;

/** '#rrggbb' to linear light. */
export function linear(hex: string): [number, number, number] {
  const part = (at: number) => {
    const s = parseInt(hex.slice(at, at + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [part(1), part(3), part(5)];
}
