import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TOKENS_JSON_PATH = path.resolve(__dirname, '../../tokens.json');
const OUTPUT_CSS_PATH = path.resolve(__dirname, '../src/tokens/tokens.css');

const SKIP_ROOT_KEYS = new Set([
  '$schema',
  'meta',
  'statusContract',
  'holographicStatusContract',
  'modes',
]);

export const MODE_SELECTOR_MAP: Record<string, string> = {
  light: ":root[data-theme='light']",
  glassClear: ":root[data-glass='clear']",
  glassLiquid: ":root[data-glass='liquid']",
  glassTinted: ":root[data-glass='tinted']",
  lightGlassClear: ":root[data-theme='light'][data-glass='clear']",
  lightGlassLiquid: ":root[data-theme='light'][data-glass='liquid']",
  lightGlassTinted: ":root[data-theme='light'][data-glass='tinted']",
  glassCrystal: ":root[data-glass='crystal']",
  glassFrosted: ":root[data-glass='frosted']",
  glassSolid: ":root[data-glass='solid']",
  fringeVivid: ":root[data-fringe='vivid']",
  fringeSubtle: ":root[data-fringe='subtle']",
  fringeOff: ":root[data-fringe='off']",
  tiltFlat: ":root[data-tilt='flat']",
  reducedTransparency: ":root[data-transparency='reduced']",
  lightReducedTransparency: ":root[data-theme='light'][data-transparency='reduced']",
  moreContrast: ":root[data-contrast='more']",
  lightMoreContrast: ":root[data-theme='light'][data-contrast='more']",
  reducedMotion: ":root[data-motion='reduced']",
};

const MODE_ORDER = [
  'glassClear',
  'glassLiquid',
  'glassTinted',
  'glassCrystal',
  'glassFrosted',
  'glassSolid',
  'fringeVivid',
  'fringeSubtle',
  'fringeOff',
  'tiltFlat',
  'light',
  'lightGlassClear',
  'lightGlassLiquid',
  'lightGlassTinted',
  'moreContrast',
  'lightMoreContrast',
  'reducedTransparency',
  'lightReducedTransparency',
  'reducedMotion',
] as const;

interface TokenLeaf {
  path: string;
  cssVar: string;
  value: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function walkTokens(
  node: Record<string, unknown>,
  prefix: string,
  leaves: TokenLeaf[],
  seenVars: Set<string>,
): void {
  if ('$value' in node) {
    const ext = node.$extensions;
    const cssVar =
      isPlainObject(ext) && isPlainObject(ext.vetaos) && typeof ext.vetaos.cssVar === 'string'
        ? ext.vetaos.cssVar
        : null;
    if (!cssVar) {
      throw new Error(`Token at "${prefix}" is missing $extensions.vetaos.cssVar`);
    }
    if (seenVars.has(cssVar)) {
      throw new Error(`Duplicate cssVar "${cssVar}" at "${prefix}"`);
    }
    seenVars.add(cssVar);
    leaves.push({
      path: prefix,
      cssVar,
      value: String(node.$value),
    });
    return;
  }

  for (const [key, val] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    if (isPlainObject(val)) {
      walkTokens(val, prefix ? `${prefix}.${key}` : key, leaves, seenVars);
    }
  }
}

export function normalizeColorSyntax(value: string): string {
  // Convert rgba(r, g, b, a) -> rgb(r g b / pct%)
  let out = value.replace(
    /rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9]*\.?[0-9]+)\s*\)/gi,
    (_m, r: string, g: string, b: string, a: string) => {
      const pct = Math.round(parseFloat(a) * 1000) / 10;
      return `rgb(${r} ${g} ${b} / ${pct}%)`;
    },
  );
  // Convert rgb(r, g, b) -> rgb(r g b)
  out = out.replace(
    /rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi,
    (_m, r: string, g: string, b: string) => `rgb(${r} ${g} ${b})`,
  );
  // Lowercase and shorten #RRGGBB hexes
  out = out.replace(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{8}|[0-9a-fA-F]{3})\b/g, (_m, hex: string) => {
    const lower = hex.toLowerCase();
    if (
      lower.length === 6 &&
      lower[0] === lower[1] &&
      lower[2] === lower[3] &&
      lower[4] === lower[5]
    ) {
      return `#${lower[0]}${lower[2]}${lower[4]}`;
    }
    if (
      lower.length === 8 &&
      lower[0] === lower[1] &&
      lower[2] === lower[3] &&
      lower[4] === lower[5] &&
      lower[6] === lower[7]
    ) {
      return `#${lower[0]}${lower[2]}${lower[4]}${lower[6]}`;
    }
    return `#${lower}`;
  });
  return out;
}

function normalizeFontKeywords(value: string): string {
  return value
    .replace(/\bBlinkMacSystemFont\b/g, 'blinkmacsystemfont')
    .replace(/\bMenlo\b/g, 'menlo')
    .replace(/\bcurrentColor\b/g, 'currentcolor');
}

function normalizeUrls(value: string): string {
  return value
    .replace(/url\(\s*['"]?\.\.\/assets\/([^'")]+)['"]?\s*\)/g, "url('/assets/$1')")
    .replace(/url\(\s*([^'"\s)][^)]*)\s*\)/g, "url('$1')");
}

export function formatTokenValue(raw: string, pathToVar: Map<string, string>): string {
  const resolved = raw.replace(/\{([a-zA-Z0-9_.]+)\}/g, (_m, refPath: string) => {
    const mapped = pathToVar.get(refPath);
    if (!mapped) {
      throw new Error(`Unresolved token reference "{${refPath}}"`);
    }
    return `var(${mapped})`;
  });
  return normalizeFontKeywords(normalizeUrls(normalizeColorSyntax(resolved)));
}

function emitBlock(selector: string, entries: Array<[string, string]>, indent = ''): string[] {
  const lines: string[] = [`${indent}${selector} {`];
  let prevWasStandardProp = false;
  for (const [k, v] of entries) {
    const isCustomProp = k.startsWith('--');
    if (prevWasStandardProp && isCustomProp) {
      lines.push('');
    }
    lines.push(`${indent}  ${k}: ${v};`);
    prevWasStandardProp = !isCustomProp;
  }
  lines.push(`${indent}}`);
  return lines;
}

export function assertNoDuplicateJsonKeys(rawText: string): void {
  let i = 0;
  const n = rawText.length;

  function skipWs(): void {
    while (
      i < n &&
      (rawText[i] === ' ' || rawText[i] === '\t' || rawText[i] === '\n' || rawText[i] === '\r')
    ) {
      i++;
    }
  }

  function parseString(): string {
    const start = i;
    i++;
    while (i < n) {
      const ch = rawText[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        const slice = rawText.slice(start, i + 1);
        i++;
        return JSON.parse(slice) as string;
      }
      i++;
    }
    throw new SyntaxError('Unterminated JSON string');
  }

  function parseValue(pathStr: string): void {
    skipWs();
    if (i >= n) throw new SyntaxError('Unexpected end of JSON input');
    const ch = rawText[i];
    if (ch === '{') {
      parseObject(pathStr);
    } else if (ch === '[') {
      parseArray(pathStr);
    } else if (ch === '"') {
      parseString();
    } else {
      while (
        i < n &&
        rawText[i] !== ',' &&
        rawText[i] !== '}' &&
        rawText[i] !== ']' &&
        !/\s/.test(rawText[i] ?? '')
      ) {
        i++;
      }
    }
  }

  function parseObject(pathStr: string): void {
    i++;
    skipWs();
    const seen = new Set<string>();
    if (rawText[i] === '}') {
      i++;
      return;
    }
    while (i < n) {
      skipWs();
      if (rawText[i] !== '"') {
        throw new SyntaxError(`Expected JSON object key at index ${i}`);
      }
      const key = parseString();
      const keyPath = pathStr ? `${pathStr}.${key}` : key;
      if (seen.has(key)) {
        throw new Error(`Duplicate JSON key "${key}" at "${keyPath}"`);
      }
      seen.add(key);
      skipWs();
      if (rawText[i] !== ':') {
        throw new SyntaxError(`Expected ":" after key "${key}" at index ${i}`);
      }
      i++;
      parseValue(keyPath);
      skipWs();
      if (rawText[i] === ',') {
        i++;
        continue;
      }
      if (rawText[i] === '}') {
        i++;
        return;
      }
      throw new SyntaxError(`Expected "," or "}" in object at index ${i}`);
    }
    throw new SyntaxError('Unterminated JSON object');
  }

  function parseArray(pathStr: string): void {
    i++;
    skipWs();
    if (rawText[i] === ']') {
      i++;
      return;
    }
    let idx = 0;
    while (i < n) {
      parseValue(`${pathStr}[${idx}]`);
      idx++;
      skipWs();
      if (rawText[i] === ',') {
        i++;
        continue;
      }
      if (rawText[i] === ']') {
        i++;
        return;
      }
      throw new SyntaxError(`Expected "," or "]" in array at index ${i}`);
    }
    throw new SyntaxError('Unterminated JSON array');
  }

  skipWs();
  parseValue('');
}

export function parseTokensJson(rawText: string): Record<string, unknown> {
  assertNoDuplicateJsonKeys(rawText);
  return JSON.parse(rawText) as Record<string, unknown>;
}

export function generateTokensCss(tokensJsonPath = TOKENS_JSON_PATH): string {
  const rawText = fs.readFileSync(tokensJsonPath, 'utf8');
  const data = parseTokensJson(rawText);

  const leaves: TokenLeaf[] = [];
  const seenVars = new Set<string>();

  for (const [key, val] of Object.entries(data)) {
    if (SKIP_ROOT_KEYS.has(key)) continue;
    if (isPlainObject(val)) {
      walkTokens(val, key, leaves, seenVars);
    }
  }

  if (leaves.length !== 332) {
    throw new Error(`Expected 332 base tokens in tokens.json, found ${leaves.length}`);
  }

  const pathToVar = new Map<string, string>();
  for (const leaf of leaves) {
    pathToVar.set(leaf.path, leaf.cssVar);
  }

  const lines: string[] = [
    '/* GENERATED FILE — DO NOT EDIT. Run: npm run gen:tokens (source: /tokens.json) */',
    '',
  ];

  // :root block
  const rootEntries: Array<[string, string]> = [['color-scheme', 'dark']];
  for (const leaf of leaves) {
    rootEntries.push([leaf.cssVar, formatTokenValue(leaf.value, pathToVar)]);
  }
  lines.push(...emitBlock(':root', rootEntries), '');

  // Responsive inspector width
  lines.push(
    '@media (width <= 1599px) {',
    ...emitBlock(
      ':root',
      [
        ['--inspector-width', '312px'],
        ['--safe-right-inspector', '344px'],
      ],
      '  ',
    ),
    '}',
    '',
  );

  // 19 mode blocks
  const modes = isPlainObject(data.modes) ? data.modes : {};
  for (const modeKey of MODE_ORDER) {
    const modeMap = modes[modeKey];
    const selector = MODE_SELECTOR_MAP[modeKey];
    if (!isPlainObject(modeMap) || !selector) {
      throw new Error(`Missing mode "${modeKey}" in tokens.json or MODE_SELECTOR_MAP`);
    }
    const modeEntries: Array<[string, string]> = [];
    if (modeKey === 'light') {
      modeEntries.push(['color-scheme', 'light']);
    }
    for (const [cssVar, rawVal] of Object.entries(modeMap)) {
      modeEntries.push([cssVar, formatTokenValue(String(rawVal), pathToVar)]);
    }
    lines.push(...emitBlock(selector, modeEntries), '');
  }

  // @media (prefers-contrast: more)
  const moreContrastMap = modes.moreContrast as Record<string, unknown>;
  const lightMoreContrastMap = modes.lightMoreContrast as Record<string, unknown>;
  lines.push(
    '@media (prefers-contrast: more) {',
    ...emitBlock(
      ":root:not([data-contrast='normal'])",
      Object.entries(moreContrastMap).map(([k, v]) => [k, formatTokenValue(String(v), pathToVar)]),
      '  ',
    ),
    '',
    ...emitBlock(
      ":root[data-theme='light']:not([data-contrast='normal'])",
      Object.entries(lightMoreContrastMap).map(([k, v]) => [
        k,
        formatTokenValue(String(v), pathToVar),
      ]),
      '  ',
    ),
    '}',
    '',
  );

  // @media (prefers-reduced-transparency: reduce)
  const reducedTransMap = modes.reducedTransparency as Record<string, unknown>;
  const lightReducedTransMap = modes.lightReducedTransparency as Record<string, unknown>;
  lines.push(
    '@media (prefers-reduced-transparency: reduce) {',
    ...emitBlock(
      ":root:not([data-transparency='full'])",
      Object.entries(reducedTransMap).map(([k, v]) => [k, formatTokenValue(String(v), pathToVar)]),
      '  ',
    ),
    '',
    ...emitBlock(
      ":root[data-theme='light']:not([data-transparency='full'])",
      Object.entries(lightReducedTransMap).map(([k, v]) => [
        k,
        formatTokenValue(String(v), pathToVar),
      ]),
      '  ',
    ),
    '}',
    '',
  );

  // Reduced motion rules (no !important)
  lines.push(
    ":root[data-motion='reduced'] *,",
    ":root[data-motion='reduced'] *::before,",
    ":root[data-motion='reduced'] *::after {",
    '  animation-duration: 0.001ms;',
    '  animation-iteration-count: 1;',
    '  transition-duration: 0.001ms;',
    '  scroll-behavior: auto;',
    '}',
    '',
    '@media (prefers-reduced-motion: reduce) {',
    "  :root:not([data-motion='full']) {",
    '    --motion-fast: 0ms;',
    '    --motion-base: 0ms;',
    '    --motion-settle: 0ms;',
    '    --hv-motion-intent: 0ms;',
    '    --hv-motion-lock: 0ms;',
    '    --hv-motion-rise: 0ms;',
    '    --hv-motion-open: 0ms;',
    '    --hv-motion-close: 0ms;',
    '  }',
    '',
    "  :root:not([data-motion='full']) *,",
    "  :root:not([data-motion='full']) *::before,",
    "  :root:not([data-motion='full']) *::after {",
    '    animation-duration: 0.001ms;',
    '    animation-iteration-count: 1;',
    '    transition-duration: 0.001ms;',
    '    scroll-behavior: auto;',
    '  }',
    '}',
    '',
  );

  // Engine cyan remap ([data-space='engine'], 0 ID selectors)
  lines.push(
    ...emitBlock("[data-space='engine']", [
      ['--apple-blue', '#6fe3ff'],
      ['--apple-blue-label', '#6fe3ff'],
      ['--apple-blue-soft', 'rgb(111 227 255 / 12%)'],
      ['--apple-blue-border', 'rgb(111 227 255 / 42%)'],
      ['--apple-blue-glow', 'rgb(111 227 255 / 24%)'],
    ]),
    '',
  );

  return lines.join('\n');
}

function main(): void {
  const isCheck = process.argv.includes('--check');
  const generated = generateTokensCss();

  if (isCheck) {
    if (!fs.existsSync(OUTPUT_CSS_PATH)) {
      console.error(`FAIL: ${OUTPUT_CSS_PATH} does not exist. Run: npm run gen:tokens`);
      process.exit(1);
    }
    const existing = fs.readFileSync(OUTPUT_CSS_PATH, 'utf8');
    if (existing !== generated) {
      console.error(
        `FAIL: ${OUTPUT_CSS_PATH} is out of date with /tokens.json. Run: npm run gen:tokens`,
      );
      process.exit(1);
    }
    console.log('OK: web/src/tokens/tokens.css matches /tokens.json (332 tokens, 19 modes)');
    return;
  }

  fs.mkdirSync(path.dirname(OUTPUT_CSS_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_CSS_PATH, generated, 'utf8');
  console.log(`Generated ${OUTPUT_CSS_PATH} (${generated.split('\n').length} lines)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
