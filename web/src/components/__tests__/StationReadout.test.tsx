import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'StationReadout.module.css'),
  'utf8',
);

describe('StationReadout shipped station frame CSS guards', () => {
  it('uses a solid station surface with a 1px line, and a state card that is a rounded plane without one', () => {
    const ruleOf = (cls: string) => new RegExp(`\\.${cls} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    for (const cls of ['station', 'stateCard']) expect(ruleOf(cls)).toMatch(/background:\s*var\(--hv-panel-solid\);/);
    expect(ruleOf('station')).toMatch(/border:\s*1px solid var\(--hv-card-border\);/);
    expect(ruleOf('station')).toMatch(/border-radius:\s*0;/);
    expect(ruleOf('stateCard')).toMatch(/border-radius:\s*var\(--radius-panel\);/);
    expect(ruleOf('stateCard')).not.toMatch(/border:/);
    expect(css).not.toMatch(/corner-shape|backdrop-filter|box-shadow|gradient/);
  });

  it('keeps a 1px --hv-focus-ring focus-visible ring on shipped controls', () => {
    expect(css).toMatch(
      /\.back:focus-visible,\s*\n\.tab:focus-visible\s*\{[^}]*outline:\s*1px solid var\(--hv-focus-ring\)/s,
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

describe('StationPage shared tablist keyboard across all callers', () => {
  const cases = [
    ['money', '/money', 3],
    ['knowledge', '/knowledge', 4],
    ['fitness', '/fitness', 3],
    ['school', '/school', 3],
    ['settings', '/settings?settings=general', 9],
  ] as const;

  for (const [station, path, count] of cases) {
    it(`${station} tabs keep roving tabindex, arrows, Home/End, and manual activation`, () => {
      localStorage.clear();
      const { container, unmount } = render(
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>,
      );
      const list = container.querySelector<HTMLElement>(`[data-testid="${station}-tabs"]`)!;
      const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      expect(tabs).toHaveLength(count);
      const selected = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      expect(selected).toBeGreaterThanOrEqual(0);
      expect(tabs[selected]).toHaveAttribute('tabindex', '0');
      tabs[selected]!.focus();
      fireEvent.keyDown(tabs[selected]!, { key: 'ArrowRight' });
      expect(tabs[(selected + 1) % tabs.length]).toHaveFocus();
      fireEvent.keyDown(document.activeElement!, { key: 'End' });
      expect(tabs[tabs.length - 1]).toHaveFocus();
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
      expect(tabs[0]).toHaveFocus();
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
      expect(tabs[tabs.length - 1]).toHaveFocus();
      fireEvent.keyDown(document.activeElement!, { key: 'Home' });
      expect(tabs[0]).toHaveFocus();
      const target = tabs.length - 1;
      tabs[target]!.focus();
      fireEvent.keyDown(tabs[target]!, { key: 'Enter' });
      expect(tabs[target]).toHaveAttribute('aria-selected', 'true');
      expect(tabs[target]).toHaveAttribute('tabindex', '0');
      unmount();
    });
  }
});
