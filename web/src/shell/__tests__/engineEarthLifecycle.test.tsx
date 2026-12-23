import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';

describe('Engine Earth pause/resume lifecycle (arbiter stop-before-start)', () => {
  let simulateMock: ReturnType<typeof vi.fn>;
  let rafQueue: Array<(t: number) => void>;

  beforeEach(() => {
    localStorage.clear();
    // The Map draws its own Earth, so the backdrop Earth is tested behind Fleet.
    localStorage.setItem('vetaos.v4.earthBackdrop', 'on');
    document.documentElement.classList.remove('is-earth-paused-hidden');
    document.documentElement.removeAttribute('data-motion');
    rafQueue = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      if (id > 0 && id <= rafQueue.length) {
        rafQueue[id - 1] = () => undefined;
      }
    });
    simulateMock = vi.fn();
    window.__vetaEngine = {
      getState: vi.fn(() => ({ mode: 'webgl' })),
      simulateWebGLFallback: simulateMock as unknown as (enable: boolean) => unknown,
    };
  });

  const flushRaf = () => {
    act(() => {
      const pending = rafQueue.splice(0, rafQueue.length);
      for (const cb of pending) cb(performance.now());
    });
  };

  afterEach(() => {
    delete window.__vetaEngine;
    vi.restoreAllMocks();
  });

  it('synchronously pauses WebGL Earth on leaving Engine and resumes on next rAF on re-entry', () => {
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(simulateMock).not.toHaveBeenCalled();

    fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
    expect(simulateMock).toHaveBeenCalledTimes(1);
    expect(simulateMock).toHaveBeenCalledWith(true);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(true);

    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    fireEvent.click(document.querySelector('[data-testid="engine-tab-fleet"]')!);
    // Deferred start: must not resume synchronously in the click frame
    expect(simulateMock).toHaveBeenCalledTimes(1);
    flushRaf();
    expect(simulateMock).toHaveBeenCalledTimes(2);
    expect(simulateMock).toHaveBeenLastCalledWith(false);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(false);
  });

  it('keeps pause/resume balanced across rapid Engine -> Life -> Engine reversals', () => {
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
    expect(simulateMock).toHaveBeenLastCalledWith(true);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(true);

    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    fireEvent.click(document.querySelector('[data-testid="engine-tab-fleet"]')!);
    flushRaf();
    expect(simulateMock).toHaveBeenLastCalledWith(false);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(false);
  });

  it('does not call simulateWebGLFallback on native fallback mode', () => {
    window.__vetaEngine = {
      getState: vi.fn(() => ({ mode: 'fallback' })),
      simulateWebGLFallback: simulateMock as unknown as (enable: boolean) => unknown,
    };
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
    expect(simulateMock).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(false);

    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    fireEvent.click(document.querySelector('[data-testid="engine-tab-fleet"]')!);
    expect(simulateMock).not.toHaveBeenCalled();
  });
});
