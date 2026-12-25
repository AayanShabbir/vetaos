import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = `${process.cwd()}/src`;

function readCss(rel: string): string {
  return readFileSync(`${src}/${rel}`, 'utf8');
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

type DeclMap = Record<string, string>;
interface CssRule {
  selectors: string[];
  decls: DeclMap;
  vars: DeclMap;
  order: number;
}

function parseDecls(body: string): DeclMap {
  const out: DeclMap = {};
  for (const part of body.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).replace(/\s+/g, ' ').trim();
    if (prop && value) out[prop] = value;
  }
  return out;
}

function parseRules(css: string): CssRule[] {
  const cleaned = stripComments(css);
  const rules: CssRule[] = [];
  let order = 0;
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned)) !== null) {
    const selectorText = (match[1] ?? '').replace(/\s+/g, ' ').trim();
    if (!selectorText || selectorText.startsWith('@')) continue;
    const body = match[2] ?? '';
    const decls = parseDecls(body);
    const vars: DeclMap = {};
    for (const [key, value] of Object.entries(decls)) {
      if (key.startsWith('--')) vars[key] = value;
    }
    rules.push({
      selectors: selectorText.split(',').map((s) => s.trim()).filter(Boolean),
      decls,
      vars,
      order: order++,
    });
  }
  return rules;
}

/** Removes @media/@supports/@keyframes blocks so only unconditional rules remain. */
function stripAtBlocks(css: string): string {
  const cleaned = stripComments(css);
  let out = '';
  let i = 0;
  while (i < cleaned.length) {
    if (/^@(media|supports|keyframes|container)\b/.test(cleaned.slice(i))) {
      const brace = cleaned.indexOf('{', i);
      if (brace < 0) break;
      let depth = 0;
      let j = brace;
      for (; j < cleaned.length; j += 1) {
        if (cleaned[j] === '{') depth += 1;
        else if (cleaned[j] === '}') {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      i = j + 1;
    } else {
      out += cleaned[i];
      i += 1;
    }
  }
  return out;
}

function parseUnconditionalRules(css: string): CssRule[] {
  return parseRules(stripAtBlocks(css));
}

function parseCompound(
  raw: string,
): { root: boolean; attrs: Record<string, string> } | null {
  let text = raw.trim();
  if (!text) return null;
  let root = false;
  if (text.startsWith(':root')) {
    root = true;
    text = text.slice(5);
  }
  const attrs: Record<string, string> = {};
  const attrRe = /\[([a-z-]+)='([^']*)'\]/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(text)) !== null) {
    attrs[match[1] ?? ''] = match[2] ?? '';
  }
  const rest = text.replace(attrRe, '').trim();
  if (rest) return null;
  return { root, attrs };
}

function compoundMatches(
  compound: { root: boolean; attrs: Record<string, string> },
  attrs: Record<string, string>,
  allowRoot: boolean,
): boolean {
  if (compound.root && !allowRoot) return false;
  for (const [key, value] of Object.entries(compound.attrs)) {
    if (attrs[key] !== value) return false;
  }
  return true;
}

function compoundSpec(compound: { root: boolean; attrs: Record<string, string> }): number {
  return (compound.root ? 1 : 0) + Object.keys(compound.attrs).length;
}

interface ScopeTarget {
  rootAttrs: Record<string, string>;
  elementAttrs?: Record<string, string>;
}

interface ResolvedRule {
  spec: number;
  order: number;
  vars: DeclMap;
}

function matchingRules(rules: CssRule[], target: ScopeTarget): ResolvedRule[] {
  const matched: ResolvedRule[] = [];
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      const parts = selector.split(/\s+/).filter(Boolean);
      if (parts.length === 0 || parts.length > 2) continue;
      if (parts.length === 1) {
        const compound = parseCompound(parts[0] ?? '');
        if (!compound) continue;
        if (target.elementAttrs) {
          if (compound.root) continue;
          if (!compoundMatches(compound, target.elementAttrs, false)) continue;
        } else if (!compoundMatches(compound, target.rootAttrs, true)) {
          continue;
        }
        matched.push({ spec: compoundSpec(compound), order: rule.order, vars: rule.vars });
        continue;
      }
      if (!target.elementAttrs) continue;
      const left = parseCompound(parts[0] ?? '');
      const right = parseCompound(parts[1] ?? '');
      if (!left || !right || right.root) continue;
      if (!compoundMatches(left, target.rootAttrs, true)) continue;
      if (!compoundMatches(right, target.elementAttrs, false)) continue;
      matched.push({
        spec: compoundSpec(left) + compoundSpec(right),
        order: rule.order,
        vars: rule.vars,
      });
    }
  }
  matched.sort((a, b) => (a.spec === b.spec ? a.order - b.order : a.spec - b.spec));
  return matched;
}

function resolveScope(rules: CssRule[], target: ScopeTarget): DeclMap {
  const out: DeclMap = {};
  if (target.elementAttrs) {
    Object.assign(out, resolveRoot(rules, target.rootAttrs));
  }
  for (const match of matchingRules(rules, target)) {
    Object.assign(out, match.vars);
  }
  return out;
}

function resolveRoot(rules: CssRule[], rootAttrs: Record<string, string>): DeclMap {
  const out: DeclMap = {};
  for (const match of matchingRules(rules, { rootAttrs })) {
    Object.assign(out, match.vars);
  }
  return out;
}

function resolveVar(vars: DeclMap, name: string, depth = 0): string {
  if (depth > 12) throw new Error(`var cycle at ${name}`);
  const raw = vars[name];
  if (raw === undefined) throw new Error(`unresolved token ${name}`);
  const value = raw.trim();
  const alias = value.match(/^var\((--[a-z0-9-]+)\)$/);
  if (alias) return resolveVar(vars, alias[1] ?? '', depth + 1);
  return value;
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseColor(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const digits = hex[1] ?? '';
    const full =
      digits.length === 3
        ? digits
            .split('')
            .map((ch) => `${ch}${ch}`)
            .join('')
        : digits;
    return {
      r: Number.parseInt(full.slice(0, 2), 16),
      g: Number.parseInt(full.slice(2, 4), 16),
      b: Number.parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgb = value.match(
    /^rgb\(\s*([0-9]+)\s+([0-9]+)\s+([0-9]+)(?:\s*\/\s*([0-9.]+)%?)?\s*\)$/,
  );
  if (rgb) {
    let alpha = 1;
    if (rgb[4] !== undefined) {
      alpha = value.includes(`${rgb[4]}%`) ? Number(rgb[4]) / 100 : Number(rgb[4]);
    }
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: alpha,
    };
  }
  throw new Error(`not a solid color: ${value}`);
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

function pairContrast(vars: DeclMap, fgVar: string, bgVar: string): number {
  const fg = parseColor(resolveVar(vars, fgVar));
  const base = parseColor(resolveVar(vars, '--hv-surface'));
  const rawBg = parseColor(resolveVar(vars, bgVar));
  const bg = rawBg.a < 1 ? composite(rawBg, base) : rawBg;
  const solidFg = fg.a < 1 ? composite(fg, bg) : fg;
  return contrastRatio(solidFg, bg);
}

const ENGINE_DARK_ROOT: Record<string, string> = {
  'data-theme': 'dark',
  'data-space': 'engine',
};
const ENGINE_LIGHT_ROOT: Record<string, string> = { ...ENGINE_DARK_ROOT, 'data-theme': 'light' };
const LIFE_LIGHT_ROOT: Record<string, string> = {
  ...ENGINE_LIGHT_ROOT,
  'data-space': 'apple',
};
const LIFE_DARK_ROOT: Record<string, string> = { ...ENGINE_DARK_ROOT, 'data-space': 'apple' };
const LIFE_HUD_SCOPE: Record<string, string> = { 'data-hud': 'on' };

const TEXT_PAIRS: Array<[string, string]> = [
  ['--text-primary', '--hv-surface'],
  ['--text-secondary', '--hv-surface'],
  ['--text-tertiary', '--hv-surface'],
  ['--text-primary', '--surface-control'],
  ['--text-secondary', '--surface-recessed-bg'],
  ['--apple-blue-label', '--hv-surface'],
  ['--apple-amber-label', '--hv-surface'],
  ['--apple-red-label', '--hv-surface'],
  ['--apple-green-label', '--hv-surface'],
  ['--hv-text-primary', '--hv-surface'],
  ['--hv-text-secondary', '--hv-surface'],
  ['--hv-status-working', '--hv-surface'],
  ['--hv-status-idle', '--hv-surface'],
  ['--hv-status-offline', '--hv-surface'],
  ['--hv-accent', '--hv-surface'],
];

function expectScopeContrast(scope: DeclMap, label: string): void {
  for (const [fgVar, bgVar] of TEXT_PAIRS) {
    const ratio = pairContrast(scope, fgVar, bgVar);
    expect(
      ratio,
      `${label}: ${fgVar} on ${bgVar} is ${ratio.toFixed(2)}:1`,
    ).toBeGreaterThanOrEqual(4.5);
  }
}

function extractMediaBlocks(css: string): Array<{ query: string; maxWidth: number; body: string }> {
  const cleaned = stripComments(css);
  const blocks: Array<{ query: string; maxWidth: number; body: string }> = [];
  const re = /@media\s*\(([^)]*)\)\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned)) !== null) {
    const open = re.lastIndex - 1;
    let depth = 0;
    let j = open;
    for (; j < cleaned.length; j += 1) {
      if (cleaned[j] === '{') depth += 1;
      else if (cleaned[j] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const query = match[1] ?? '';
    const widthMatch = query.match(/width\s*<=\s*(\d+)px/);
    if (!widthMatch) continue;
    blocks.push({
      query,
      maxWidth: Number(widthMatch[1]),
      body: cleaned.slice(open + 1, j),
    });
  }
  return blocks;
}

function focusDeclsFor(css: string, cls: string): string[] {
  const rules = parseRules(css);
  const out: string[] = [];
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      if (!selector.includes(`.${cls}:focus-visible`)) continue;
      const decls = Object.entries(rule.decls)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ');
      out.push(decls);
    }
  }
  return out;
}

function isInsetRing(decls: string): boolean {
  if (!/outline(-offset)?\s*:/.test(decls)) return false;
  if (/outline\s*:\s*none|outline\s*:\s*0/.test(decls)) return false;
  const offset = decls.match(/outline-offset\s*:\s*(-?\d+(?:\.\d+)?)px/);
  return offset !== null && Number(offset[1]) <= 0;
}

describe('P6a journey visual contracts', () => {
  it('light and dark HUD scopes keep labelled text at >= 4.5:1 contrast', () => {
    const dark = parseUnconditionalRules(readCss('tokens/tokens.css'));
    const apple = parseUnconditionalRules(readCss('tokens/apple.css'));
    const hud = parseUnconditionalRules(readCss('tokens/hud.css'));
    // Token files import in order tokens.css, apple.css, hud.css.
    const rules = [...dark, ...apple, ...hud].map((rule, index) => ({ ...rule, order: index }));

    const darkEngine = resolveScope(rules, { rootAttrs: ENGINE_DARK_ROOT });
    expectScopeContrast(darkEngine, 'dark engine root');

    const lightEngine = resolveScope(rules, { rootAttrs: ENGINE_LIGHT_ROOT });
    expectScopeContrast(lightEngine, 'light engine root');

    const darkLife = resolveScope(rules, {
      rootAttrs: LIFE_DARK_ROOT,
      elementAttrs: LIFE_HUD_SCOPE,
    });
    expectScopeContrast(darkLife, 'dark HUD surface');

    const lightLife = resolveScope(rules, {
      rootAttrs: LIFE_LIGHT_ROOT,
      elementAttrs: LIFE_HUD_SCOPE,
    });
    expectScopeContrast(lightLife, 'light HUD surface');

    for (const [label, scope] of [
      ['dark engine root', darkEngine],
      ['light engine root', lightEngine],
      ['dark HUD surface', darkLife],
      ['light HUD surface', lightLife],
    ] as const) {
      const ring = pairContrast(scope, '--focus-ring-color', '--hv-surface');
      expect(ring, `${label}: focus ring is ${ring.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
      const hvRing = pairContrast(scope, '--hv-focus-ring', '--hv-surface');
      expect(hvRing, `${label}: hv focus ring is ${hvRing.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
    }
  });

  it('gives every clipped journey control and every Map button an inset focus ring', () => {
    const chrome = readCss('shell/EngineChrome.module.css');
    const map = readCss('stations/engine/map/EngineMapView.module.css');
    const workspace = readCss('stations/engine/workspaces/EngineWorkspacePanel.module.css');
    const life = readCss('stations/life/LifeStation.module.css');

    const insetCases: Array<[string, string]> = [
      ['engineBack', chrome],
      ['backBtn', workspace],
      ['primaryBtn', workspace],
      ['lifeBack', life],
      ['lifeAgent', life],
    ];
    for (const [cls, css] of insetCases) {
      const decls = focusDeclsFor(css, cls);
      expect(decls.length, `missing :focus-visible rule for .${cls}`).toBeGreaterThan(0);
      expect(
        decls.some(isInsetRing),
        `.${cls} is clipped by a chamfer and needs an inset focus ring`,
      ).toBe(true);
    }

    // One rule covers every Map button. The terminal skin takes the ring from 2px to 1px.
    expect(map).toMatch(/\.map button:focus-visible\s*\{\s*outline:\s*[12]px[^}]*outline-offset:\s*-[12]px/);
  });

  it('keeps the ledger zone visible and compacts the Engine status bar at 900px', () => {
    const chrome = readCss('shell/EngineChrome.module.css');
    const blocks = extractMediaBlocks(chrome);

    for (const block of blocks) {
      expect(
        block.body,
        `@media (${block.query}) must not hide the ledger zone`,
      ).not.toMatch(/\.statusZone:first-child\s*\{[^}]*display:\s*none/);
    }

    expect(
      blocks.some(
        (block) =>
          block.maxWidth >= 900 &&
          block.maxWidth <= 1280 &&
          /\.zoneLabel\s*\{[^}]*display:\s*none/.test(block.body),
      ),
      'a compact rule covering 900px should hide secondary zone labels to fit the ledger',
    ).toBe(true);

    expect(chrome, 'no text under 12 px').not.toMatch(/font-size:\s*(\d|1[01])px/);
  });

  it('keeps the workspace panel inside a 900x700 viewport with no clipped Back control', () => {
    const css = readCss('stations/engine/workspaces/EngineWorkspacePanel.module.css');
    expect(css).toMatch(/width:\s*min\(520px,\s*calc\(100vw - 112px\)\)/);
    expect(css).toMatch(/inset:\s*56px auto 56px 88px/);
    expect(css).toMatch(/flex:\s*none/);
    expect(css).toMatch(/\.backBtn:focus-visible/);
  });

  it('disables journey transitions under both reduced-motion mechanisms', () => {
    const files = [
      'shell/StationWindow.module.css',
      'components/Segmented.module.css',
      'stations/engine/workspaces/EngineWorkspacePanel.module.css',
      'stations/engine/overview/EngineOverviewView.module.css',
    ];
    for (const file of files) {
      const css = stripComments(readCss(file));
      expect(css, `${file} should disable transitions under data-motion=reduced`).toMatch(
        /\[data-motion='reduced'\][\s\S]*?transition:\s*none/,
      );
      expect(css, `${file} should disable transitions under prefers-reduced-motion`).toMatch(
        /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?transition:\s*none/,
      );
    }
  });
});

describe('names in CSS modules', () => {
  it('has no digit before a small letter: the build renames ".p6bHost" to "p6BHost" and the class is lost', () => {
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.module.css'));
    expect(files.length).toBeGreaterThan(50);
    const lost = files.flatMap((file) =>
      [...stripComments(readCss(file)).matchAll(/\.([A-Za-z_][\w-]*\d[a-z][\w-]*)/g)].map((name) => `${file}: ${name[1]}`),
    );
    expect(lost).toEqual([]);
  });
});

describe('the frame around a station', () => {
  it('lets every station fill it: Brief says no width of its own and was half as wide as the window', () => {
    const css = stripComments(readCss('shell/StationSwitcher.module.css'));
    expect(css).toMatch(/\.host \{[^}]*display: flex;/);
    expect(css).toMatch(/\.host > \* \{\s*flex: 1;\s*min-width: 0;/);
  });
});

describe('what is gone for good', () => {
  it('has no word of the old sky in the sample data, the page and the styles', () => {
    expect(readCss('data/savant.ts')).not.toMatch(/earth|night-side|orbit|\bshader calibration/i);
    expect(readCss('../index.html')).not.toContain('data-backdrop-owner');
    expect(readCss('tokens/v4r4-dark.css')).not.toMatch(/hubble|p2r3-sky|p2r3-orbit/);
  });

  it('keeps the red dot of Diagnostics a dot, without the room that the red chip has for its word', () => {
    expect(readCss('components/kit/kit.module.css')).toMatch(/\.dot\.fail \{\s*padding: 0;\s*color: var\(--hv-status-offline\);/);
  });
});
