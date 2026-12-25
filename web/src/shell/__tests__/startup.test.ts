import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = process.cwd();
const html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');

function scriptTag(src: string): string {
  const escaped = src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(new RegExp(`<script\\b[^>]*src=["']${escaped}["'][^>]*>`));
  expect(match, `missing script tag for ${src}`).not.toBeNull();
  return match![0];
}

describe('startup shell', () => {
  it('does not block first paint on vendor chart and grid scripts', () => {
    for (const src of ['/vendor/uplot/uPlot.iife.min.js', '/vendor/gridstack/gridstack-all.js']) {
      expect(scriptTag(src), `${src} must be deferred`).toMatch(/\bdefer\b/);
    }
    expect(scriptTag('/src/main.tsx')).toContain('type="module"');
  });

  it('ships every vendor file that the page and the 3D pictures load', () => {
    for (const rel of [
      'public/vendor/uplot/uPlot.iife.min.js',
      'public/vendor/uplot/uPlot.min.css',
      'public/vendor/gridstack/gridstack-all.js',
      'public/vendor/gridstack/gridstack.min.css',
      'public/vendor/three.module.min.js',
      'public/assets/veta/veta.bin',
    ]) {
      expect(fs.existsSync(path.join(webRoot, rel)), rel).toBe(true);
    }
  });
});
