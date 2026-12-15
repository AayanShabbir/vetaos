import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = process.cwd();
const html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');

function parseHtml(): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('pre-JS Horizon shell', () => {
  it('ships accessible branded shell content inside #root before the module entry', () => {
    const doc = parseHtml();
    const root = doc.getElementById('root');
    expect(root).not.toBeNull();
    expect(root!.textContent?.trim()).not.toBe('');

    const heading = root!.querySelector('h1');
    expect(heading).not.toBeNull();
    expect(heading!.textContent).toContain('VetaOS');
    expect(root!.textContent).toContain('Horizon');
    expect(root!.querySelector('main')).not.toBeNull();
    const status = root!.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status!.getAttribute('aria-live')).toBe('polite');
    const mark = root!.querySelector('img');
    expect(mark?.getAttribute('src')).toBe('/assets/sprites/vetaos-mark.svg');
    expect(root!.querySelector('script')).toBeNull();

    const rootIndex = html.indexOf('id="root"');
    const moduleIndex = html.indexOf('<script type="module"');
    expect(rootIndex).toBeGreaterThan(-1);
    expect(moduleIndex).toBeGreaterThan(rootIndex);
  });

  it('keeps every script external or the existing import map without inline script changes', () => {
    const doc = parseHtml();
    const scripts = Array.from(doc.querySelectorAll('script'));
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      const external = script.getAttribute('src');
      const importMap = script.getAttribute('type') === 'importmap';
      expect(Boolean(external || importMap), script.getAttribute('type') ?? 'inline').toBe(true);
    }
  });
});
