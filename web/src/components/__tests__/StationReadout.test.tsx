import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'StationReadout.module.css'),
  'utf8',
);

describe('StationReadout shipped station frame CSS guards', () => {
  it('uses a glass station surface, a solid state-card fallback, and a chamfered panel', () => {
    expect(css).toMatch(
      /\.station\s*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--hv-surface\)[^)]*transparent\)/s,
    );
    expect(css).toMatch(
      /\.stateCard\s*\{[^}]*background:\s*color-mix\(in srgb,\s*var\(--hv-panel-solid\)/s,
    );
    expect(css).toMatch(/\.station\s*\{[^}]*clip-path:\s*polygon\(/s);
    expect(css).toContain('var(--hv-chamfer-panel)');
  });

  it('keeps a 2px --hv-focus-ring focus-visible ring on shipped controls', () => {
    expect(css).toMatch(
      /\.back:focus-visible,\s*\n\.tab:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--hv-focus-ring\)/s,
    );
  });

  it('keeps the compact breakpoint at 900x700 and hides no station frame region', () => {
    const compactIdx = css.indexOf('@media (width <= 1000px), (height <= 700px)');
    expect(compactIdx).toBeGreaterThan(-1);
    const compact = css.slice(compactIdx);
    expect(compact).not.toMatch(/display:\s*none/);
    expect(compact).not.toMatch(/\.station\s*\{[^}]*display:\s*none/s);
    expect(compact).not.toMatch(/\.header\s*\{[^}]*display:\s*none/s);
    expect(compact).not.toMatch(/\.tabs\s*\{[^}]*display:\s*none/s);
    expect(compact).not.toMatch(/\.body\s*\{[^}]*display:\s*none/s);
  });
});
