import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { ENGINE_TAB_ORDER } from '../../../data/shell';

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
const click = (testId: string) => fireEvent.click(document.querySelector(`[data-testid="${testId}"]`)!);

describe('the ground under the Engine', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('starts no solar stage on any tab, one canvas hero on Overview and no WebGL on the others, even with the old settings stored', async () => {
    localStorage.setItem('vetaos.v4.earthBackdrop', 'on');
    localStorage.setItem('vetaos.h8.skyMode', 'deep');
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener('error', onError);
    open('/engine/map');
    for (const tab of ENGINE_TAB_ORDER) {
      getContext.mockClear();
      click(`engine-tab-${tab}`);
      await act(async () => {
        await vi.dynamicImportSettled();
      });
      expect(document.getElementById('v4-viewport-shell')).toHaveAttribute('data-backdrop-owner', 'none');
      expect(document.getElementById('solar-stage')).toBeNull();
      // The heroes that draw on a canvas: the Reactor in 3D, and the waterfall of the Stream, which is flat.
      const hero = { overview: 'engine-hero', stream: 'stream-hero' }[tab as string];
      const canvases = document.querySelectorAll('canvas');
      expect(canvases, tab).toHaveLength(hero ? 1 : 0);
      if (hero) expect(canvases[0]!.closest(`[data-testid="${hero}"]`), tab).not.toBeNull();
      const kinds = getContext.mock.calls.map(([kind]) => String(kind));
      if (tab !== 'overview') expect(kinds.filter((kind) => kind !== '2d'), tab).toEqual([]);
    }
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
  });

  it('has no planet words on the Overview or on the Map', () => {
    for (const path of ['/engine/overview', '/engine/map']) {
      open(path);
      const panel = document.querySelector(path.endsWith('map') ? '#panel-orbital' : '#panel-overview')!;
      expect(panel).toHaveClass('is-active');
      // "Earth Shader Calibration" is the title of a sample task, not a name of this screen.
      expect(panel.textContent!.replaceAll('Earth Shader Calibration', '')).not.toMatch(/earth|globe|planet|orbit/i);
      cleanup();
    }
  });

  it('leaves zero accumulated listeners or timers across Engine -> Life -> Engine', () => {
    vi.useFakeTimers();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    open('/engine/map');
    const cycle = () => {
      for (const target of ['engine-back', 'dock-engine']) {
        click(target);
        act(() => {
          vi.advanceTimersByTime(500);
        });
      }
      return { open: add.mock.calls.length - remove.mock.calls.length, timers: vi.getTimerCount() };
    };
    const first = cycle();
    expect(cycle()).toEqual(first);
  });

  // An import() of a public file leaves no trace in jsdom, so the sources are read instead.
  it('names no Earth file to load, in the page or in any source file', () => {
    const sources = (readdirSync('src', { recursive: true }) as string[])
      .filter((path) => /\.(tsx?|css)$/.test(path) && !path.includes('__tests__') && !path.includes('.test.'))
      .map((path) => `src/${path}`);
    expect(sources).toContain('src/shell/ViewportShellCore.tsx');
    const loaders = [...sources, 'index.html'].filter((path) =>
      /\/js\/earth|\/assets\/earth\/|OrbitControls/.test(readFileSync(path, 'utf8')),
    );
    expect(loaders).toEqual([]);
  });

  it('keeps the protected public earth.js byte-identical', () => {
    expect(createHash('sha256').update(readFileSync('public/js/earth.js')).digest('hex')).toBe(
      '2d04c441bc4258f9bfcc1924d5d5e7692cea478e5928ede0f376f8154c3dd72f',
    );
  });
});
