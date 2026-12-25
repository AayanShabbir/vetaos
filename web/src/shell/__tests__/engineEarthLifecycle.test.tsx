import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';
import { EngineProvider } from '../../data/engineStore';
import { EarthStage } from '../EarthStage';
import { StationProvider } from '../useStation';

// The app gives this stage no turn any more: no tab has an Earth behind its content.
// Its own pause and resume are tested on the stage itself.
const stage = (active: boolean) => (
  <MemoryRouter initialEntries={['/engine/fleet']}>
    <EngineProvider>
      <StationProvider>
        <EarthStage active={active} loadEarthEngine={loadEarth} />
      </StationProvider>
    </EngineProvider>
  </MemoryRouter>
);
const loadEarth = () => Promise.resolve();

describe('Engine Earth pause/resume lifecycle', () => {
  let simulateMock: ReturnType<typeof vi.fn>;
  let rafQueue: Array<(t: number) => void>;

  beforeEach(() => {
    localStorage.clear();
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

  it('never resumes the backdrop Earth behind an Engine tab, even with the old setting on', () => {
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const shell = document.getElementById('v4-viewport-shell')!;
    for (const tab of ['fleet', 'system', 'pipelines', 'plan', 'approval', 'overview']) {
      fireEvent.click(document.querySelector(`[data-testid="engine-tab-${tab}"]`)!);
      flushRaf();
      expect(shell).toHaveAttribute('data-backdrop-owner', 'none');
    }
    expect(simulateMock).not.toHaveBeenCalledWith(false);
    expect(document.querySelector('#solar-stage')).toBeNull();
  });

  it('synchronously pauses WebGL Earth when it loses its turn and resumes when it gets it back', () => {
    const { rerender } = render(stage(true));
    expect(simulateMock).not.toHaveBeenCalled();

    rerender(stage(false));
    expect(simulateMock).toHaveBeenCalledTimes(1);
    expect(simulateMock).toHaveBeenCalledWith(true);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(true);

    rerender(stage(true));
    expect(simulateMock).toHaveBeenCalledTimes(2);
    expect(simulateMock).toHaveBeenLastCalledWith(false);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(false);
  });

  it('keeps pause/resume balanced across rapid reversals', () => {
    const { rerender } = render(stage(true));
    for (let i = 0; i < 3; i += 1) {
      rerender(stage(false));
      expect(simulateMock).toHaveBeenLastCalledWith(true);
      rerender(stage(true));
      expect(simulateMock).toHaveBeenLastCalledWith(false);
    }
    expect(simulateMock).toHaveBeenCalledTimes(6);
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(false);
  });

  it('does not call simulateWebGLFallback on native fallback mode', () => {
    window.__vetaEngine = {
      getState: vi.fn(() => ({ mode: 'fallback' })),
      simulateWebGLFallback: simulateMock as unknown as (enable: boolean) => unknown,
    };
    const { rerender } = render(stage(true));
    rerender(stage(false));
    expect(simulateMock).not.toHaveBeenCalled();
    expect(document.documentElement.classList.contains('is-earth-paused-hidden')).toBe(false);
    rerender(stage(true));
    expect(simulateMock).not.toHaveBeenCalled();
  });
});
