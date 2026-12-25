import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateTokensCss, MODE_SELECTOR_MAP, parseTokensJson } from './gen-tokens';

const TOKENS_CSS_PATH = path.resolve(__dirname, '../src/tokens/tokens.css');

describe('gen-tokens', () => {
  const generated = generateTokensCss();

  it('is deterministic across repeated invocations', () => {
    expect(generateTokensCss()).toBe(generated);
  });

  it('matches web/src/tokens/tokens.css on disk byte-for-byte (--check)', () => {
    const onDisk = fs.readFileSync(TOKENS_CSS_PATH, 'utf8');
    expect(onDisk).toBe(generated);
  });

  it('contains all 327 :root custom properties and all 19 mode selectors', () => {
    const rootBlock = generated.slice(generated.indexOf(':root {'), generated.indexOf('\n@media'));
    const varMatches = rootBlock.match(/^\s*--[a-z0-9-]+:/gm) ?? [];
    expect(varMatches).toHaveLength(327);

    for (const selector of Object.values(MODE_SELECTOR_MAP)) {
      expect(generated).toContain(`${selector} {`);
    }
  });

  it('enforces Stylelint & forbidden-patterns invariants', () => {
    expect(generated).not.toContain('!important');
    expect(generated).not.toMatch(/#[a-zA-Z_-]+\s*[,{]/);
  });

  it('ships one flat skin in every mode: no picture, gradient, blur, shadow or tilt, and corners of 8px at most', () => {
    expect(generated).not.toMatch(/url\(|gradient\(|blur\((?!0)|saturate\(|perspective\(|\binset\b/);
    // Engine shares the base palette; blue means "running now" there too.
    expect(generated).not.toContain("[data-space='engine']");
    for (const [, name, value] of generated.matchAll(/^\s*(--[a-z0-9-]+): (.+);$/gm)) {
      if (/^--(cut|radius|hv-chamfer|hv-radius)-/.test(name ?? '')) expect(parseInt(value ?? '', 10), name).toBeLessThanOrEqual(8);
      if (/-(shadow|glow)$|^--shadow-/.test(name ?? '') && !/^--apple-/.test(name ?? ''))
        // Not `none`: inside a list it would make the whole box-shadow invalid. A glow may be `none`.
        expect(['none', '0 0 transparent'], name).toContain(value);
      if (/^--.*shadow/.test(name ?? '')) expect(value, name).not.toBe('none');
      if (/^--(hv-)?motion-/.test(name ?? '')) expect(parseInt(value ?? '', 10), name).toBeLessThanOrEqual(120);
    }
  });

  it('rejects duplicate root and nested JSON keys', () => {
    expect(() => parseTokensJson('{"meta": {}, "meta": {}}')).toThrow(/Duplicate JSON key "meta"/);
    expect(() => parseTokensJson('{"color": {"bg": {"a": 1, "a": 2}}}')).toThrow(
      /Duplicate JSON key "a" at "color\.bg\.a"/,
    );

    const tmpPath = path.join(os.tmpdir(), `dup-tokens-${Date.now()}.json`);
    const validRaw = fs.readFileSync(path.resolve(__dirname, '../../tokens.json'), 'utf8');
    const dupRaw = validRaw.replace('"meta": {', '"meta": {"_dup": 1},\n  "meta": {');
    fs.writeFileSync(tmpPath, dupRaw, 'utf8');
    try {
      expect(() => generateTokensCss(tmpPath)).toThrow(/Duplicate JSON key "meta"/);
    } finally {
      fs.rmSync(tmpPath, { force: true });
    }
  });
});
