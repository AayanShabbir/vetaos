import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { PlanetAnchorLayer, type PlanetAnchorLayerProps } from '../../../shell/PlanetAnchorLayer';
import { createPlanetSelection } from '../../../shell/planetSelection';
import { anchorForId } from '../../../shell/planetAnchor';
import { StationProvider } from '../../../shell/useStation';
import { MoneyStation } from '../MoneyStation';

describe('P6b MoneyStation navigation and back', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-motion', 'reduced');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-motion');
  });

  it('reaches Money from the solar shell and Back restores focus', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-money'));
    expect(document.documentElement.dataset.domain).toBe('money');
    fireEvent.click(screen.getByTestId('money-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });
});

describe('Money PlanetAnchorLayer and telescoping metadata (restored)', () => {
  afterEach(() => {
    delete window.__vetaSolar;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('R3: PlanetAnchorLayer compactGapDiameter clamps pin geometry via rAF and handles pinDetail tones, omitted delta, badge fallback, and resolveLabel', () => {
    const origInnerW = window.innerWidth;
    const origInnerH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });

    let rafId = 0;
    const rafMap = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafId += 1;
      rafMap.set(rafId, cb);
      return rafId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      rafMap.delete(id);
    });
    const flushRaf = (time = 16) => {
      const entries = Array.from(rafMap.entries());
      rafMap.clear();
      for (const [, cb] of entries) cb(time);
    };

    window.__vetaSolar = {
      getState: () => ({
        mode: 'webgl',
        focus: 'jupiter',
        settled: true,
        frameCount: 1,
        texturedFrames: 1,
        running: true,
        fallbackReason: null,
      }),
      setFocus: vi.fn(),
      setAnchor: vi.fn(),
      getAnchor: () => ({
        yaw: 0,
        targetYaw: 0,
        yawVel: 0,
        settled: true,
        bearing: 0,
        restYaw: 0,
        anchor: { lat: 33, lon: 20 },
      }),
    };

    const propsBase: PlanetAnchorLayerProps = {
      prefix: 'money',
      selectedId: 'money-row-NVDA',
      tabLabels: { stocks: 'Stocks', budget: 'Budget', paper: 'Paper' },
      resolveLabel: (id: string) => `Custom:${id}`,
      pinDetail: { value: '$146.13', delta: '+3.65%', tone: 'up', badge: 'NVDA' },
      compactGapDiameter: false,
    };

    const { rerender, container } = render(<PlanetAnchorLayer {...propsBase} />);
    act(() => {
      flushRaf(16);
    });
    const dotUnclamped = container.querySelector<HTMLElement>('.earth-marker-dot')!;
    const unclampedLeft = parseFloat(dotUnclamped.style.left);

    // Enable compactGapDiameter -> effectiveDiameter shrinks on 1024x600 so pin X moves closer to centreX
    rerender(<PlanetAnchorLayer {...propsBase} compactGapDiameter />);
    act(() => {
      flushRaf(32);
    });
    const dotClamped = container.querySelector<HTMLElement>('.earth-marker-dot')!;
    const clampedLeft = parseFloat(dotClamped.style.left);
    expect(clampedLeft).not.toBe(unclampedLeft);
    expect(clampedLeft).toBeLessThan(unclampedLeft);

    // tone: 'down' + badge fallback (omitted badge -> falls back to resolved label)
    rerender(
      <PlanetAnchorLayer
        {...propsBase}
        pinDetail={{ value: '$212.08', delta: '-2.31%', tone: 'down' }}
      />,
    );
    expect(container.querySelector('[class*="calloutBadge"]')?.textContent).toBe('Custom:money-row-NVDA');
    expect(container.querySelector('[class*="calloutDelta"]')?.className).toMatch(/calloutDown/);

    // tone: 'neutral' + omitted delta
    rerender(
      <PlanetAnchorLayer
        {...propsBase}
        pinDetail={{ value: '$100.00', tone: 'neutral', badge: 'NEU' }}
      />,
    );
    expect(container.querySelector('[class*="calloutBadge"]')?.textContent).toBe('NEU');
    expect(container.querySelector('[class*="calloutDelta"]')).toBeNull();

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerW });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerH });
  });
});

describe('P6b Money pending anchor and setAnchor spy contracts (review-08)', () => {
  afterEach(() => {
    delete window.__vetaSolar;
    delete window.__planetPendingAnchor;
  });

  it('drives the shipped setAnchor spy through createPlanetSelection, the real lifeAnchor module, and window.__planetPendingAnchor', () => {
    const setAnchorSpy = vi.fn();
    window.__vetaSolar = {
      getState: () => ({
        mode: 'webgl',
        focus: 'jupiter',
        settled: true,
        frameCount: 1,
        texturedFrames: 1,
        running: true,
        fallbackReason: null,
      }),
      setFocus: vi.fn(),
      setAnchor: setAnchorSpy,
    } as unknown as typeof window.__vetaSolar;
    const store = createPlanetSelection(null, anchorForId);
    expect(setAnchorSpy).not.toHaveBeenCalled();
    store.focusAnchor('money-row-TSLA');
    expect(setAnchorSpy).toHaveBeenCalledWith({ lat: 48, lon: -84.44 });
    expect(window.__planetPendingAnchor).toEqual({ lat: 48, lon: -84.44 });
    store.focusAnchor('money-budget-rent');
    expect(setAnchorSpy).toHaveBeenCalledWith({ lat: 21.78, lon: -160.48 });
    store.focusAnchor('money-paper-QQQ');
    expect(setAnchorSpy).toHaveBeenCalledWith({ lat: 20.35, lon: 73.89 });
    store.clearAnchor();
    expect(setAnchorSpy).toHaveBeenCalledWith(null);
    expect(window.__planetPendingAnchor).toBeNull();
  });

  it('an exiting MoneyStation does not claim the planet anchor', () => {
    const setAnchorSpy = vi.fn();
    window.__vetaSolar = { setAnchor: setAnchorSpy } as unknown as typeof window.__vetaSolar;
    render(
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <MoneyStation isExiting />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(setAnchorSpy).not.toHaveBeenCalled();
  });
});
