export const RADII = {
  sm: 0,
  md: 0,
  lg: 0,
  xl: 0,
  panel: 0,
  window: 0,
  pill: 0,
} as const;

export function effectiveRadius(rawRadius: number, width: number, height: number): number {
  const halfMin = Math.min(width, height) / 2;
  return Math.max(0, Math.min(rawRadius, halfMin));
}

/**
 * 4-zone Ariakit concentric nested-radius rule (mirrors web/scripts/eyecheck.ts):
 * - gap <= R/2      -> R - gap
 * - R/2 < gap <= R  -> max(R/2, ownRadius ?? R/2)
 * - R < gap < 2*R   -> ownRadius ?? R/2
 * - gap >= 2*R      -> ownRadius ?? R
 */
export function innerRadius(outerRadius: number, gap: number, ownRadius?: number): number {
  const R = Math.max(0, outerRadius);
  const g = Math.max(0, gap);
  if (g <= R / 2) {
    return Math.max(0, Math.round((R - g) * 100) / 100);
  }
  if (g <= R) {
    return Math.max(R / 2, ownRadius ?? R / 2);
  }
  if (g < 2 * R) {
    return ownRadius ?? R / 2;
  }
  return ownRadius ?? R;
}

/**
 * Nested HUD chamfer cut rule (plan R-g):
 * inner cut = max(0, outerCut - padding). Panels are square, so there is no minimum cut.
 */
export function innerChamfer(outerCut: number, padding: number): number {
  return Math.max(0, Math.round((outerCut - padding) * 100) / 100);
}
