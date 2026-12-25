/* Contrast of the ink tokens on the ground tokens, measured from the colours the page has now. */

export interface Swatch {
  name: string;
  token: string;
}

export const GROUNDS: readonly Swatch[] = [
  { name: 'Ground', token: '--bg-void' },
  { name: 'Panel', token: '--hv-surface' },
  { name: 'Raised', token: '--hv-panel-elevated' },
  { name: 'Hover', token: '--surface-control-hover' },
  { name: 'Chosen', token: '--surface-node-selected' },
];

export const INKS: readonly Swatch[] = [
  { name: 'Ink', token: '--text-primary' },
  { name: 'Second', token: '--text-secondary' },
  { name: 'Lowest', token: '--text-tertiary' },
  { name: 'Act here', token: '--hv-accent' },
  { name: 'Healthy', token: '--hv-status-working' },
  { name: 'Waits', token: '--hv-status-attention' },
];

/** The least contrast for text of this size (WCAG AA). */
export const LEAST = 4.5;

function channels(hex: string): [number, number, number] | null {
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(hex);
  const long = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  const parts = short ? short.slice(1).map((digit) => digit + digit) : long?.slice(1);
  if (!parts) return null;
  return parts.map((part) => parseInt(part, 16)) as [number, number, number];
}

function luminance(rgb: readonly number[]): number {
  const [r, g, b] = rgb.map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** 1 to 21, or null when a colour is not a plain hex value. */
export function contrast(ink: string, ground: string): number | null {
  const [a, b] = [channels(ink.trim()), channels(ground.trim())];
  if (!a || !b) return null;
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

export type ContrastGrid = readonly (readonly (number | null)[])[];

/** By ground, then by ink. */
export function measureContrast(element: Element = document.documentElement): ContrastGrid {
  const style = getComputedStyle(element);
  const read = ({ token }: Swatch) => style.getPropertyValue(token);
  return GROUNDS.map((ground) => INKS.map((ink) => contrast(read(ink), read(ground))));
}

/** The design sheet keeps the lowest ink off the chosen ground. */
export const isUsed = (ground: Swatch, ink: Swatch) => !(ground.name === 'Chosen' && ink.name === 'Lowest');
