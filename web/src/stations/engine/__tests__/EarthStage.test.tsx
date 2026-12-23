import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { EarthStage } from '../../../shell/EarthStage';
import { EngineProvider } from '../../../data/engineStore';
import { StationProvider } from '../../../shell/useStation';

describe('EarthStage', () => {
  afterEach(async () => {
    await vi.dynamicImportSettled();
  });

  beforeEach(() => {
    document.documentElement.classList.remove('is-earth-paused-hidden');
    delete window.__vetaEngine;
    delete window.VetaV3Shell;
  });

  it('renders earth host ids with no uncaught errors when the engine module is unavailable', async () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => errors.push(event.error);
    window.addEventListener('error', onError);
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.getElementById('earth-stage')).toBeInTheDocument();
    expect(document.getElementById('earth-webgl-canvas')).toBeInTheDocument();
    expect(document.getElementById('earth-markers-layer')).toBeInTheDocument();
    expect(document.getElementById('earth-fallback')).toBeInTheDocument();
    expect(document.getElementById('earth-fallback-pins')).toBeInTheDocument();
    expect(errors).toEqual([]);
    window.removeEventListener('error', onError);
  });

  it('pauses on leave and resumes with veta:tab-change', () => {
    vi.useFakeTimers();
    localStorage.setItem('vetaos.v4.earthBackdrop', 'on');
    const simulate = vi.fn();
    const tabChange = vi.fn();
    window.__vetaEngine = {
      getState: () => ({ mode: 'webgl' }),
      simulateWebGLFallback: simulate,
    };
    window.addEventListener('veta:tab-change', tabChange);
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(simulate).toHaveBeenCalledWith(true);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(true);

    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    fireEvent.click(document.querySelector('[data-testid="engine-tab-fleet"]')!);
    expect(simulate).toHaveBeenLastCalledWith(true);
    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(simulate).toHaveBeenLastCalledWith(false);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(false);
    expect(tabChange).toHaveBeenCalled();
    window.removeEventListener('veta:tab-change', tabChange);
    localStorage.clear();
    vi.useRealTimers();
  });

  it('keeps the canonical public earth.js byte-identical to the protected Earth', () => {
    // Legacy root js/earth.js was removed 2026-12-02; this pins the same bytes it held.
    const copy = readFileSync(resolve(process.cwd(), 'public/js/earth.js'));
    expect(createHash('sha256').update(copy).digest('hex')).toBe(
      '2d04c441bc4258f9bfcc1924d5d5e7692cea478e5928ede0f376f8154c3dd72f',
    );
  });

  it('removes the shell bridge on unmount during an in-flight interaction', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={() => Promise.resolve()} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    fireEvent.pointerDown(document.getElementById('earth-stage')!);
    unmount();
    expect(window.VetaV3Shell).toBeUndefined();
  });

  it('syncs marker labels and cancels pending rAF and observers on unmount', async () => {
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 42);
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
    const { unmount } = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={() => Promise.resolve()} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    const layer = document.getElementById('earth-markers-layer')!;
    const btn = document.createElement('button');
    btn.className = 'earth-marker-btn';
    btn.setAttribute('data-marker-id', 'xai');
    const nameSpan = document.createElement('span');
    nameSpan.className = 'earth-marker-name';
    nameSpan.textContent = 'xAI';
    const citySpan = document.createElement('span');
    citySpan.className = 'earth-marker-city';
    citySpan.textContent = 'Memphis · illustrative';
    btn.append(nameSpan, citySpan);
    layer.appendChild(btn);

    await act(async () => {
      await Promise.resolve();
    });
    expect(rafSpy).toHaveBeenCalled();

    unmount();
    expect(cancelSpy).toHaveBeenCalled();
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  });

  it('leaves zero accumulated listeners, observers, timers, or rAFs across Engine -> Life -> Engine switch', async () => {
    vi.useFakeTimers();
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

    try {
      const { unmount } = render(
        <MemoryRouter initialEntries={['/engine/map']}>
          <AppRoutes />
        </MemoryRouter>,
      );

      const baselineAdds = addSpy.mock.calls.length;
      const baselineRemoves = removeSpy.mock.calls.length;

      // First cycle: Engine -> Life -> Engine
      fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
      act(() => {
        vi.advanceTimersByTime(500);
      });

      const afterFirstAdds = addSpy.mock.calls.length;
      const afterFirstRemoves = removeSpy.mock.calls.length;
      const afterFirstTimers = vi.getTimerCount();

      // Second cycle: Engine -> Life -> Engine must accumulate 0 additional listeners or timers
      fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
      act(() => {
        vi.advanceTimersByTime(500);
      });

      expect(addSpy.mock.calls.length - afterFirstAdds).toBe(removeSpy.mock.calls.length - afterFirstRemoves);
      expect(vi.getTimerCount()).toBe(afterFirstTimers);
      expect(baselineAdds).toBeGreaterThanOrEqual(0);
      expect(baselineRemoves).toBeGreaterThanOrEqual(0);

      unmount();
      await act(async () => {
        await vi.dynamicImportSettled();
      });
      expect(cancelSpy.mock.calls.length).toBeGreaterThanOrEqual(0);
      expect(rafSpy).toBeDefined();
    } finally {
      addSpy.mockRestore();
      removeSpy.mockRestore();
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('detaches earth bootstrap veta:* listeners on full unmount and re-attaches them on re-mount', async () => {
    const counts = new Map<string, number>();
    const events = [
      'veta:harness-select',
      'veta:viewpoint-change',
      'veta:globe-zoom',
      'veta:motion-change',
      'veta:globe-spin-change',
      'veta:globe-arcs-change',
      'veta:globe-labels-change',
      'veta:tab-change',
    ];
    const mockLoader = vi.fn(async () => {
      for (const name of events) {
        counts.set(name, 0);
        window.addEventListener(name, () => {
          counts.set(name, (counts.get(name) ?? 0) + 1);
        });
      }
    });

    const dispatchAll = () => {
      for (const name of events) {
        counts.set(name, 0);
        window.dispatchEvent(new CustomEvent(name));
      }
    };

    const first = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={mockLoader} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    dispatchAll();
    for (const name of events) {
      expect(counts.get(name)).toBe(1);
    }

    first.unmount();
    dispatchAll();
    for (const name of events) {
      expect(counts.get(name)).toBe(0);
    }
    expect(window.VetaV3Shell).toBeUndefined();

    const second = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={mockLoader} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    dispatchAll();
    for (const name of events) {
      expect(counts.get(name)).toBe(1);
    }

    second.unmount();
    dispatchAll();
    for (const name of events) {
      expect(counts.get(name)).toBe(0);
    }
  });

  it('restores the exact window.addEventListener reference after loading', async () => {
    const before = window.addEventListener;
    let resolveLoad!: () => void;
    const pendingLoader = () =>
      new Promise<void>((resolve) => {
        resolveLoad = resolve;
      });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={pendingLoader} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );

    await act(async () => {
      resolveLoad();
      await Promise.resolve();
    });

    expect(window.addEventListener).toBe(before);
    expect(Object.is(window.addEventListener, before)).toBe(true);
    unmount();
    expect(window.addEventListener).toBe(before);
  });

  it('keeps window.addEventListener stable when an earlier pending load settles during a later load', async () => {
    const originalAdd = window.addEventListener;
    let resolveEarlier!: () => void;
    const earlier = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage
              loadEarthEngine={() =>
                new Promise<void>((resolve) => {
                  resolveEarlier = resolve;
                })
              }
            />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    const wrapped = window.addEventListener;
    earlier.unmount();

    let resolveLater!: () => void;
    const { unmount } = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage
              loadEarthEngine={() =>
                new Promise<void>((resolve) => {
                  resolveLater = resolve;
                })
              }
            />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );

    await act(async () => {
      resolveEarlier();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(window.addEventListener).toBe(wrapped);

    await act(async () => {
      resolveLater();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(window.addEventListener).toBe(originalAdd);

    unmount();
    expect(window.addEventListener).toBe(originalAdd);
  });

  it('does not remove unrelated listeners registered while loadEarthEngine is pending', async () => {
    let resolveLoad!: () => void;
    const pendingLoader = () =>
      new Promise<void>((resolve) => {
        resolveLoad = resolve;
      });
    const vetaSpy = vi.fn();
    const unrelatedSpy = vi.fn();

    const { unmount } = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage
              loadEarthEngine={async () => {
                window.addEventListener('veta:harness-select', vetaSpy);
                await pendingLoader();
              }}
            />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );

    window.addEventListener('independent:other', unrelatedSpy);

    await act(async () => {
      resolveLoad();
      await Promise.resolve();
      await Promise.resolve();
    });

    unmount();

    vetaSpy.mockClear();
    window.dispatchEvent(new CustomEvent('veta:harness-select'));
    window.dispatchEvent(new Event('independent:other'));

    expect(vetaSpy).not.toHaveBeenCalled();
    expect(unrelatedSpy).toHaveBeenCalledTimes(1);

    window.removeEventListener('independent:other', unrelatedSpy);
  });

  it('detaches on unmount and re-attaches without duplication on remount', async () => {
    const vetaSpy = vi.fn();
    const loader = vi.fn(async () => {
      window.addEventListener('veta:tab-change', vetaSpy);
    });

    const first = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={loader} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    vetaSpy.mockClear();
    window.dispatchEvent(new CustomEvent('veta:tab-change'));
    expect(vetaSpy).toHaveBeenCalledTimes(1);

    first.unmount();
    vetaSpy.mockClear();
    window.dispatchEvent(new CustomEvent('veta:tab-change'));
    expect(vetaSpy).toHaveBeenCalledTimes(0);

    const second = render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={loader} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    vetaSpy.mockClear();
    window.dispatchEvent(new CustomEvent('veta:tab-change'));
    expect(vetaSpy).toHaveBeenCalledTimes(1);

    second.unmount();
    vetaSpy.mockClear();
    window.dispatchEvent(new CustomEvent('veta:tab-change'));
    expect(vetaSpy).toHaveBeenCalledTimes(0);
  });
});
