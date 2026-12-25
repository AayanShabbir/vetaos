import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Veta drawer surface', () => {
  it('stays opaque on the HUD (Life/Engine) variant in every glass mode', () => {
    const css = readFileSync(`${process.cwd()}/src/shell/AthenaDrawer.module.css`, 'utf8');
    const hud = css.match(/\.vetaAiDrawer\[data-hud='on'\]\s*\{([^}]*)\}/);
    expect(hud).not.toBeNull();
    const body = hud?.[1] ?? '';
    expect(body).toMatch(/background-color:\s*var\(--hv-surface\);/);
    expect(body).not.toContain('--hud-window-bg');
  });
});
