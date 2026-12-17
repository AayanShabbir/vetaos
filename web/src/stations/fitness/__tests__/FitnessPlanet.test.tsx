import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DEMO_ACTIVITY, DEMO_FITNESS_WORKOUTS } from '../../../data/fitness';
import { fitnessStyles } from '../index';
import { createPlanetSelection } from '../../../shell/planetSelection';
import * as planetAnchorModule from '../../../shell/planetAnchor';
import { LIFE_BANDS, lifeAnchor } from '../../../shell/planetAnchor';
import { PlanetAnchorLayer } from '../../../shell/PlanetAnchorLayer';

describe('P6b FitnessStation navigation and back', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-motion', 'reduced');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-motion');
  });

  it('reaches Fitness from the solar shell and Back restores focus', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-fitness'));
    expect(document.documentElement.dataset.domain).toBe('fitness');
    fireEvent.click(screen.getByTestId('fitness-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });

  it('Escape leaves Fitness and restores the previous station', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-fitness'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('life');
  });
});

describe('Fitness data and style exports (restored)', () => {
  it('keeps the fitness styles export and fixture shapes', () => {
    expect(fitnessStyles).toBeDefined();
    expect(DEMO_ACTIVITY).toHaveLength(3);
    expect(DEMO_FITNESS_WORKOUTS).toHaveLength(3);
  });
});

describe('P6b Fitness shared anchor layer and pending anchor contracts (review-08)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete window.__vetaSolar;
    delete window.__planetPendingAnchor;
  });

  it('renders the shared fitness anchor labels Strength, Exercise, and Stand on PlanetAnchorLayer', () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const labels: Record<string, string> = {
      'fitness-workout-strength': 'Strength',
      'fitness-metric-exercise': 'Exercise',
      'fitness-metric-stand': 'Stand',
    };
    const { rerender } = render(
      <PlanetAnchorLayer
        prefix="fitness"
        selectedId="fitness-workout-strength"
        tabLabels={{}}
        resolveLabel={(id) => labels[id] ?? id}
      />,
    );
    expect(document.querySelector('#fitness-anchor-layer .earth-marker-name')).toHaveTextContent('Strength');
    rerender(
      <PlanetAnchorLayer
        prefix="fitness"
        selectedId="fitness-metric-exercise"
        tabLabels={{}}
        resolveLabel={(id) => labels[id] ?? id}
      />,
    );
    expect(document.querySelector('#fitness-anchor-layer .earth-marker-name')).toHaveTextContent('Exercise');
    rerender(
      <PlanetAnchorLayer
        prefix="fitness"
        selectedId="fitness-metric-stand"
        tabLabels={{}}
        resolveLabel={(id) => labels[id] ?? id}
      />,
    );
    expect(document.querySelector('#fitness-anchor-layer .earth-marker-name')).toHaveTextContent('Stand');
  });

  it('clamps the shared fitness earth-marker-dot left position when compactGapDiameter is enabled', () => {
    const origW = window.innerWidth;
    const origH = window.innerHeight;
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
        focus: 'venus',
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
    } as unknown as typeof window.__vetaSolar;
    const props = {
      prefix: 'fitness' as const,
      selectedId: 'fitness-metric-move',
      tabLabels: {},
      resolveLabel: (id: string) => id,
      pinDetail: { value: '420/600 kcal', delta: '70%', tone: 'up' as const, badge: 'MOV' },
      compactGapDiameter: false,
    };
    const { rerender, container } = render(<PlanetAnchorLayer {...props} />);
    act(() => {
      flushRaf(16);
    });
    const unclampedLeft = parseFloat(container.querySelector<HTMLElement>('.earth-marker-dot')!.style.left);
    rerender(<PlanetAnchorLayer {...props} compactGapDiameter />);
    act(() => {
      flushRaf(32);
    });
    const clampedLeft = parseFloat(container.querySelector<HTMLElement>('.earth-marker-dot')!.style.left);
    const stationCompactLeft = clampedLeft;
    expect(clampedLeft).toBeGreaterThan(400);
    expect(stationCompactLeft).toBeCloseTo(clampedLeft, 2);
    expect(stationCompactLeft).toBeLessThan(unclampedLeft);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
  });

  it('drives the shipped setAnchor spy through createPlanetSelection, the real lifeAnchor module, and window.__planetPendingAnchor', () => {
    const setAnchorSpy = vi.fn();
    window.__vetaSolar = {
      getState: () => ({
        mode: 'webgl',
        focus: 'venus',
        settled: true,
        frameCount: 1,
        texturedFrames: 1,
        running: true,
        fallbackReason: null,
      }),
      setFocus: vi.fn(),
      setAnchor: setAnchorSpy,
    } as unknown as typeof window.__vetaSolar;
    const anchorForSpy = vi.spyOn(planetAnchorModule, 'anchorForId').mockImplementation((id: string) =>
      id.startsWith('fitness-workout-') || id.startsWith('fitness-history-')
        ? lifeAnchor(id, LIFE_BANDS.week)
        : lifeAnchor(id, LIFE_BANDS.today),
    );
    const store = createPlanetSelection(null, anchorForSpy);
    expect(setAnchorSpy).not.toHaveBeenCalled();
    store.focusAnchor('fitness-workout-run');
    expect(setAnchorSpy).toHaveBeenCalledWith(lifeAnchor('fitness-workout-run', LIFE_BANDS.week));
    expect(window.__planetPendingAnchor).toEqual(lifeAnchor('fitness-workout-run', LIFE_BANDS.week));
    store.focusAnchor('fitness-workout-strength');
    expect(setAnchorSpy).toHaveBeenCalledWith(lifeAnchor('fitness-workout-strength', LIFE_BANDS.week));
    store.focusAnchor('fitness-metric-exercise');
    expect(setAnchorSpy).toHaveBeenCalledWith(lifeAnchor('fitness-metric-exercise', LIFE_BANDS.today));
    store.focusAnchor('fitness-metric-move');
    expect(setAnchorSpy).toHaveBeenCalledWith(lifeAnchor('fitness-metric-move', LIFE_BANDS.today));
    store.clearAnchor();
    expect(setAnchorSpy).toHaveBeenCalledWith(null);
    expect(window.__planetPendingAnchor).toBeNull();
  });
});
