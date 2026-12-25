import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(raw: string): Rgba {
  const value = raw.trim();
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const digits = hex[1] ?? '';
    return {
      r: Number.parseInt(digits.slice(0, 2), 16),
      g: Number.parseInt(digits.slice(2, 4), 16),
      b: Number.parseInt(digits.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgx = value.match(
    /^rgba?\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)(?:\s*,\s*([0-9.]+))?\s*\)$/,
  );
  if (rgx) {
    return {
      r: Number(rgx[1]),
      g: Number(rgx[2]),
      b: Number(rgx[3]),
      a: rgx[4] === undefined ? 1 : Number(rgx[4]),
    };
  }
  throw new Error(`Unsupported color value: ${raw}`);
}

function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function luminance(color: Rgba): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrastRatio(fg: Rgba, bg: Rgba): number {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

const tokens = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../tokens.json'), 'utf8'),
) as { modes: { light: Record<string, string> } };
const light = tokens.modes.light;
const surface = parseColor(light['--hv-surface'] ?? '#000000');

function ratioFor(name: string): number {
  const raw = light[name];
  if (!raw) throw new Error(`Missing light token ${name}`);
  const fg = parseColor(raw);
  const solid = fg.a < 1 ? composite(fg, surface) : fg;
  return contrastRatio(solid, surface);
}

describe('light Engine palette contrast (computed from token values)', () => {
  it('ships the near-white panel, dark ink, and steel-blue accent', () => {
    expect(light['--hv-surface']?.toUpperCase()).toBe('#F8FAFB');
    expect(light['--hv-text-primary']?.toUpperCase()).toBe('#111C24');
    expect(light['--hv-focus-ring']?.toUpperCase()).toBe('#0A5F7A');
  });

  it('keeps body and label text at >= 4.5:1 on the light surface', () => {
    const textTokens = [
      '--hv-text-primary',
      '--hv-text-secondary',
      '--hv-text-tertiary',
      '--hv-accent',
      '--hv-status-working',
      '--hv-status-idle',
      '--hv-status-attention',
      '--hv-status-offline',
    ];
    for (const name of textTokens) {
      const ratio = ratioFor(name);
      expect(ratio, `${name} on --hv-surface is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps focus rings, selection and strong lines at >= 3:1 on the light surface', () => {
    const edgeTokens = [
      '--hv-focus-ring',
      '--hv-edge',
      '--hv-edge-dim-solid',
      '--hv-card-border-hover',
      '--hv-border-ice-active',
      '--hv-selection-outline',
    ];
    for (const name of edgeTokens) {
      const ratio = ratioFor(name);
      expect(ratio, `${name} on --hv-surface is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
    }
  });

  it('draws quiet panel lines in the one normal line colour', () => {
    for (const name of ['--hv-edge-dim', '--hv-card-border', '--hv-border-ice'])
      expect(light[name], name).toBe('#bccad4');
  });

  it('emits the light overrides in the single generated light theme block', () => {
    const css = readFileSync(path.resolve(__dirname, 'tokens.css'), 'utf8');
    const lightBlocks = css.match(/^:root\[data-theme='light'\] \{$/gm) ?? [];
    expect(lightBlocks).toHaveLength(1);
    for (const name of [
      '--hv-surface: #f8fafb;',
      '--hv-text-primary: #111c24;',
      '--hv-focus-ring: #0a5f7a;',
    ]) {
      expect(css).toContain(name);
    }
  });
});
