import type { Reading } from './types';

export const NOT_KNOWN = 'not known';

export type Format = (value: number) => string;

export function isKnown(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

const formatters = new Map<number, Intl.NumberFormat>();

/** Grouped digits with a fixed number of decimals, so that figures stay in their columns. */
export function decimals(digits: number): Format {
  let formatter = formatters.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formatters.set(digits, formatter);
  }
  const chosen = formatter;
  return (value) => chosen.format(Object.is(value, -0) ? 0 : value).replace('-', '−');
}

export const whole = decimals(0);

/** "42 ms", "42%", or "not known". */
export function say(value: Reading | undefined, unit = '', format: Format = whole): string {
  if (!isKnown(value)) return NOT_KNOWN;
  return `${format(value)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;
}

const exact = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 8 });

/**
 * A number on a scale. It stands at an exact place, so it is not rounded: when `format` would round
 * it, all its digits are written. A format that adds words of its own is left as it is.
 */
export function scaleText(value: number, format: Format): string {
  const text = format(value);
  if (!/^−?[\d,]+(\.\d+)?$/.test(text)) return text;
  const read = Number(text.replace('−', '-').replaceAll(',', ''));
  return Math.abs(read - value) <= Math.abs(value) * 1e-7
    ? text
    : exact.format(value).replace('-', '−');
}

/** The end of a scale with its unit. */
export function sayScale(value: number, unit: string, format: Format): string {
  return say(value, unit, (number) => scaleText(number, format));
}

/** The age of a reading: "4s", "3m", "2h", "5d", short enough for a title line. Null when the time is missing or in the future. */
export function ageText(asOf: string | null, now: number): string | null {
  const then = asOf === null ? NaN : Date.parse(asOf);
  // Two clocks never agree to the second, so a small lead counts as now.
  if (Number.isNaN(then) || then - now > 5000) return null;
  const seconds = Math.max(0, Math.floor((now - then) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86_400)}d`;
}

export function spanText(ms: number): string {
  const units: Array<[number, string]> = [
    [86_400_000, 'd'],
    [3_600_000, 'h'],
    [60_000, 'min'],
    [1000, 's'],
  ];
  const [size, name] = units.find(([unit]) => ms >= unit) ?? [1, 'ms'];
  return `${Number((ms / size).toFixed(1))} ${name}`;
}

/** The next round number at or above `value`: the end of a scale. */
export function roundUp(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step =
    [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * power >= value * 0.999999) ?? 10;
  return Number((step * power).toPrecision(6));
}

export function share(value: number, low: number, high: number): number {
  return high > low ? Math.min(1, Math.max(0, (value - low) / (high - low))) : 0;
}
