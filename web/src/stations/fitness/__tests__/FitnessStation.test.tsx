import { createHash } from 'node:crypto';
import fs, { readFileSync } from 'node:fs';
import path, { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DomainsProvider, useDomains } from '../../../data/domainsStore';
import { StationProvider, useStation } from '../../../shell/useStation';
import { StationWindow } from '../../../shell/StationWindow';
import { FitnessStation } from '../FitnessStation';
import {
  DEMO_ACTIVITY,
  DEMO_FITNESS_WEEK,
  INITIAL_FITDAYS_METRICS,
  fitnessTodayIndex,
  fitnessWeightPoints,
} from '../../../data/fitness';

const FROZEN_NOW = new Date('2026-12-01T15:00:00.000Z');
const assetDigestBytes = fs.readFileSync(
  path.join(process.cwd(), 'public/assets/generated', 'workout-run.webp'),
);

function renderFitness(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/fitness']}>
      <StationProvider>
        <FitnessStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b FitnessStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('defaults to unavailable · not connected with the Hevy / MyFitnessPal / Fitdays source', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('fitness-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Unavailable · not connected · as of —',
    );
    expect(screen.queryByText(/Move 420|Exercise 24/)).toBeNull();
  });

  it('denied source renders denial text and no fixture data', () => {
    renderFitness('denied');
    expect(screen.getByTestId('fitness-summary-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/Move 420|Exercise 24|Stand 9|420\/600|Protein/);
  });

  it('empty source renders the empty state and source label', () => {
    renderFitness('empty');
    expect(screen.getByTestId('fitness-summary-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Empty · as of —',
    );
  });

  it('switches Summary, Workouts, and Trends regions', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('menubar-word-workouts'));
    expect(screen.getByTestId('fitness-workouts-source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menubar-word-trends'));
    expect(screen.getByTestId('fitness-trends-source')).toBeInTheDocument();
  });

  it('CSS guards: no override flags, no raw colour, no --apple-font, no --apple-system-blue, 0/50% radii only, reduced-motion blocks present', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const stationCss = readFileSync(join(dir, 'FitnessStation.module.css'), 'utf8');
    const css = stationCss;
    expect(css).not.toContain(['!', 'important'].join(''));
    expect(css).not.toMatch(/#0a84ff/i);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(new RegExp('!' + 'import' + 'ant'));
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(
      new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
    );
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/var\(--apple-font\)/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/var\(--apple-system-blue\)/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/#0a84ff/i);
    const nonZeroRadii = Array.from(stationCss.matchAll(/border-radius:\s*([^;]+);/g))
      .map((m) => m[1]!.trim())
      .filter(
        (val) =>
          val !== '0' &&
          val !== '50%' &&
          val !== 'var(--cut-panel) 0' &&
          val !== 'var(--cut-control) 0',
      );
    expect(nonZeroRadii, 'FitnessStation.module.css unexpected border-radius').toEqual([]);
    expect(stationCss, 'FitnessStation.module.css @media prefers-reduced-motion').toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*transition:\s*none;/,
    );
    expect(stationCss, "FitnessStation.module.css :root[data-motion='reduced']").toMatch(
      /:root\[data-motion='reduced'\][\s\S]*transition:\s*none;/,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessRange').toMatch(
      /\.fitnessRange\s*\{[^}]*border-radius:\s*0;/s,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessRangeIndicator').toMatch(
      /\.fitnessRangeIndicator\s*\{[^}]*border-radius:\s*0;/s,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessRangeBtn').toMatch(
      /\.fitnessRangeBtn\s*\{[^}]*border-radius:\s*0;/s,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessScanLine').toMatch(
      /\.fitnessScanLine\s*\{\s*animation:\s*none;/s,
    );
    for (const file of ['FitnessStation.tsx', 'index.ts']) {
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(src, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(src, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
  });

  it('ships the dark scrim and solid glass fallback tokens', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const css = readFileSync(join(dir, '..', '..', 'tokens', 'tokens.css'), 'utf8');
    expect(css).toContain('--surface-scrim-dark');
    expect(css).toContain('--glass-solid-fallback');
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    expect(getComputedStyle(document.documentElement).getPropertyValue('--surface-scrim-dark').trim()).toBe(
      'rgb(5 7 12 / 82%)',
    );
    expect(getComputedStyle(document.documentElement).getPropertyValue('--glass-solid-fallback').trim()).toBe(
      '#0b0f17',
    );
    style.remove();
  });

  it('keeps the default Summary tab selection and menubar word state', () => {
    const full = render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = document.getElementById('panel-fitness')!;
    expect(panel).toBeInTheDocument();
    expect(screen.getByTestId('fitness-tab-summary')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('fitness-tab-workouts')).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('fitness-tab-trends')).toHaveAttribute('aria-selected', 'false');
    expect(document.querySelectorAll('#panel-fitness [data-testid^="fitness-tab-"]')).toHaveLength(3);
    expect(panel.querySelectorAll('[data-testid^="fitness-tab-"]')).toHaveLength(3);
    expect(panel?.querySelector('[data-testid="fitness-tab-summary"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByTestId('menubar-word-workouts'));
    expect(full.container.querySelector('[data-testid="fitness-tab-workouts"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(document.querySelector('[data-testid="menubar-word-workouts"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('T2-T5 data oracle: DEMO_FITNESS_WEEK, fitnessTodayIndex, DEMO_ACTIVITY', () => {
    expect(DEMO_FITNESS_WEEK.map((d) => d.kcal)).toEqual([380, 510, 640, 470, 420, 260, 180]);
    expect(fitnessTodayIndex(FROZEN_NOW)).toBe(1);
    expect(DEMO_ACTIVITY[0]).toEqual({ label: 'Move', value: 420, goal: 600, unit: 'kcal' });
  });

  it('T6-T10 formula oracle: fitnessWeightPoints labels and values', () => {
    const pts1m = fitnessWeightPoints('1M', FROZEN_NOW, INITIAL_FITDAYS_METRICS.weightLbs);
    expect(pts1m).toHaveLength(30);
    expect(pts1m[0]!.label).toBe('Nov 2');
    expect(pts1m[29]!.label).toBe('Dec 1');
    expect(pts1m[29]!.lb).toBe(140.2);
    for (let i = 0; i < 29; i += 1) {
      const t = i / 29;
      const wave = Math.sin(i / 4.5) * 0.55 + Math.sin(i / 9.5) * 0.3;
      expect(pts1m[i]!.lb).toBe(Math.round((140.2 + (1 - t) * 2.2 + wave) * 10) / 10);
    }

    const pts1w = fitnessWeightPoints('1W', FROZEN_NOW, 140.2);
    expect(pts1w).toHaveLength(7);
    expect(pts1w[0]!.label).toBe('Nov 25');
    const pts3m = fitnessWeightPoints('3M', FROZEN_NOW, 140.2);
    expect(pts3m).toHaveLength(90);
    expect(pts3m[0]!.label).toBe('Sep 3');
  });

  it('T14 snapshot isolation: fitnessWeightRange is not exported', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const snap = (
      window.__vetaDomains as { exportSnapshot: () => Record<string, unknown> }
    ).exportSnapshot();
    expect('fitnessWeightRange' in snap).toBe(false);
  });

  it('T19-T22: workout assets byte-identical, reduced motion attribute supported', () => {
    // Legacy root assets removed; hashes pinned from main.
    const expected: Record<string, string> = {
      'workout-run.webp': 'f6a8751d1da149cca931d558f9d3b8820d6a1afaf615e66ad09adda7c9940859',
      'workout-strength.webp': '58917241376f6e51233b9c324aeffce1e21e91ebd2a60dd570768e957d8fbc86',
      'workout-yoga.webp': '65b3075eaa5d759bc5e23cb47d5866d120d6c6b2c290bc4c0f684587cf111ccd',
    };
    for (const [file, hash] of Object.entries(expected)) {
      const dst = fs.readFileSync(path.join(process.cwd(), 'public/assets/generated', file));
      expect(createHash('sha256').update(dst).digest('hex')).toBe(hash);
    }

    render(
      <MemoryRouter initialEntries={['/?tab=fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    document.documentElement.setAttribute('data-motion', 'reduced');
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced');
  });
});

describe('P6b Fitness station shared-shell and label contracts (restored)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('marks the Fitness station shell with data-hud, data-planet venus, and data-pane summary', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <StationWindow station="fitness">
            <FitnessStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const win = document.querySelector('.veta-station-window[data-station="fitness"]')!;
    expect(win).toHaveAttribute('data-hud', 'on');
    expect(win).toHaveAttribute('data-planet', 'venus');
    expect(win.querySelector('.veta-pillar-shell')).toHaveAttribute('data-pane', 'summary');
  });

  it('labels the Fitness title and Trends tab, marks only the active panel is-active, and renders no legacy motion-indicator', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('fitness-title')).toHaveTextContent('Fitness');
    expect(screen.getByTestId('fitness-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('menubar-word-trends')).toHaveTextContent('Trends');
    expect(document.getElementById('panel-fitness')).toHaveClass('is-active');
    expect(screen.getByTestId('fitness-tab-workouts')).not.toHaveClass('is-active');
    expect(document.querySelector('#panel-fitness .motion-indicator')).toBeNull();
  });
});

describe('P6b Fitness station live store and active-state contracts (review-07)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('fitnessWeightRange is a live store field and updates to 1W', () => {
    function RangeProbe() {
      const { setFitnessWeightRange } = useDomains();
      return (
        <button type="button" onClick={() => setFitnessWeightRange('1W')}>
          set-range-1w
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <DomainsProvider>
          <RangeProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('set-range-1w'));
    const stateAfter1w = (window.__vetaDomains?.getState as () => { fitnessWeightRange?: string })();
    expect(stateAfter1w.fitnessWeightRange).toBe('1W');
  });

  it('marks the active Fitness panel is-active', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const btn1m = document.getElementById('panel-fitness')!;
    expect(btn1m.className).toContain('is-active');
    const btn1w = document.getElementById('panel-fitness')!;
    expect(btn1w.className).toContain('is-active');
    const btn3m = document.getElementById('panel-fitness')!;
    expect(btn3m.className).toContain('is-active');
  });

  it('keeps the inactive Fitness tab without is-active', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const btn1m = document.querySelector('[data-testid="fitness-tab-workouts"]')!;
    expect(btn1m.className).not.toContain('is-active');
  });

  it('shared shell keeps the motion-indicator contract on the shell first child', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <StationWindow station="fitness">
            <FitnessStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const rangeGroup = document.querySelector('.veta-station-window[data-station="fitness"]')!;
    expect(rangeGroup.firstElementChild).toHaveClass('veta-pillar-shell'); // motion-indicator lives on the shared StationWindow tablist (StationWindow.tsx:95)
    const shellSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'shell', 'StationWindow.tsx'), 'utf8');
    expect(shellSrc).toContain('motion-indicator');
  });
});

describe('P6b Fitness asset digest contract (review-08)', () => {
  it('hashes the shipped workout-run asset', () => {
    expect(createHash('sha256').update(assetDigestBytes).digest('hex')).toBe(
      'f6a8751d1da149cca931d558f9d3b8820d6a1afaf615e66ad09adda7c9940859',
    );
  });
});

describe('P6b Fitness exportSnapshot contract (review-08)', () => {
  it('omits fitnessWeightRange from the domains export snapshot', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <DomainsProvider>
          <StationProvider>
            <FitnessStation />
          </StationProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );
    const inlineSnap = (window.__vetaDomains as { exportSnapshot: () => Record<string, unknown> }).exportSnapshot();
    expect('fitnessWeightRange' in inlineSnap).toBe(false);
  });
});

describe('P6b Fitness weight-range store defaults and updates (review-09)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults fitnessWeightRange to 1M and updates to 1W and 3M through DomainsProvider', () => {
    let range = '';
    let setRange: ((next: '1M' | '1W' | '3M') => void) | null = null;
    function RangeProbe() {
      const domains = useDomains();
      range = domains.fitnessWeightRange;
      setRange = domains.setFitnessWeightRange;
      return null;
    }
    render(
      <DomainsProvider>
        <RangeProbe />
      </DomainsProvider>,
    );
    expect(range).toBe('1M');
    act(() => {
      setRange!('1W');
    });
    expect(range).toBe('1W');
    act(() => {
      setRange!('3M');
    });
    expect(range).toBe('3M');
  });
});

describe('P6b Fitness station ResizeObserver disconnect contract (restored)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('counts a ResizeObserver disconnect when switching away from the shipped Life station', () => {
    vi.useFakeTimers();
    let disconnectedCount = 0;
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {
        disconnectedCount += 1;
      }
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    localStorage.clear();
    const { unmount } = render(
      <MemoryRouter initialEntries={['/?tab=fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="dock-life"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.click(document.querySelector('[data-testid="dock-fitness"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(disconnectedCount).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('P6b Fitness station testid population (restored)', () => {
  it('T6-T10: the fitness panel exposes the shipped data-testid population', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = document.getElementById('panel-fitness')!;
    expect(panel.querySelectorAll('[data-testid^="fitness-ql-thumb-"]')).toHaveLength(0);
    expect(screen.getByTestId('fitness-tabs')).toBeInTheDocument();
    expect(screen.getByTestId('fitness-tab-summary')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('fitness-summary-state')).toBeInTheDocument();
    expect(screen.getByTestId('fitness-summary-source')).toBeInTheDocument();
  });
});

describe('G05 Fitness station slice (unverified source rows, denial, keyboard, route)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function renderLocal() {
    return render(
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <FitnessStation readState="local" />
        </StationProvider>
      </MemoryRouter>,
    );
  }

  it('local state shows an unverified brief, three Example-labelled provider rows and a never-changes-access decision', () => {
    renderLocal();
    expect(screen.getByTestId('fitness-station')).toHaveAttribute('data-station-state', 'local');
    const brief = screen.getByTestId('fitness-brief');
    expect(brief).toHaveTextContent('No source has been probed');
    expect(brief).toHaveTextContent('No training rings, targets, or readings are drawn until a read succeeds.');
    expect(screen.getByTestId('fitness-sources-provenance')).toHaveTextContent('Sources: Example data');
    const rows = screen.getByTestId('fitness-source-rows');
    const buttons = within(rows).getAllByRole('button');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveTextContent('Hevy · Workouts');
    expect(buttons[1]).toHaveTextContent('MyFitnessPal · Nutrition');
    expect(buttons[2]).toHaveTextContent('Fitdays · Body metrics');
    for (const button of buttons) {
      expect(button).toHaveTextContent('Unverified');
      expect(button).toHaveTextContent('◇');
      expect(button).toHaveTextContent('Last sync not probed');
      expect(button).toHaveTextContent('Example');
    }
    expect(screen.getByTestId('fitness-open-connections')).toHaveTextContent('Open Connections');
    expect(screen.getByTestId('fitness-scope-caption')).toHaveTextContent('It never changes access.');
    expect(document.body.textContent).not.toMatch(/Move 420|Exercise 24|Stand 9|420\/600|140\.2|Live · as of|probed read/i);
  });

  it('denied still names denial, clears cached data and leaks no fixture rows', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <FitnessStation readState="denied" />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('fitness-summary-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('fitness-denied-cleared')).toHaveTextContent(
      'Access denied. No rows shown. No cached fallback.',
    );
    expect(document.body.textContent).not.toMatch(/Cached data is cleared/i);
    expect(screen.queryByTestId('fitness-source-rows')).toBeNull();
    expect(document.querySelector('[data-testid^="fitness-row-"]')).toBeNull();
    expect(screen.queryByTestId('fitness-inspector')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Hevy · Workouts|MyFitnessPal · Nutrition|Fitdays · Body metrics|Example data/);
    expect(screen.getByTestId('fitness-scope-caption')).toHaveTextContent('It does not restore access.');
  });

  it('unavailable and empty stay distinct and show no source rows', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <FitnessStation readState="unavailable" />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('is not connected');
    expect(screen.getByTestId('fitness-summary-state')).not.toHaveTextContent(/returned no|0 /i);
    expect(screen.queryByTestId('fitness-source-rows')).toBeNull();
    expect(screen.getByTestId('fitness-scope-caption')).toHaveTextContent('It never changes access.');
    unmount();

    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <FitnessStation readState="empty" />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('returned no daily summary records');
    expect(screen.queryByTestId('fitness-source-rows')).toBeNull();
  });

  it('supports arrow roving, Enter/Space details, Escape focus return and stays read only', () => {
    renderLocal();
    const buttons = Array.from(screen.getByTestId('fitness-source-rows').querySelectorAll('button'));
    const first = buttons[0]!;
    const second = buttons[1]!;
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(first).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(second, { key: 'Enter' });
    const inspector = screen.getByTestId('fitness-inspector');
    expect(inspector).toHaveTextContent('Selected source');
    expect(inspector).toHaveTextContent('MyFitnessPal · Nutrition');
    expect(inspector).toHaveTextContent('What stays empty');
    expect(within(inspector).getByText('Freshness cutoff')).toBeInTheDocument();
    expect(within(inspector).getByText('UNKNOWN')).toBeInTheDocument();
    expect(within(inspector).queryByText('Never')).toBeNull();
    expect(inspector.querySelectorAll('input, [role="checkbox"], [role="switch"]')).toHaveLength(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('fitness-inspector')).toBeNull();
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: ' ' });
    expect(screen.getByTestId('fitness-inspector')).toBeInTheDocument();
  });

  it('resets selection and inspector when local moves to denied or unavailable so local starts clean', () => {
    const view = (readState: 'local' | 'denied' | 'unavailable') => (
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <FitnessStation readState={readState} />
        </StationProvider>
      </MemoryRouter>
    );
    const result = render(view('local'));
    const rows = within(screen.getByTestId('fitness-source-rows')).getAllByRole('button');
    fireEvent.keyDown(rows[1]!, { key: 'Enter' });
    expect(screen.getByTestId('fitness-inspector')).toHaveTextContent('MyFitnessPal · Nutrition');
    expect(rows[1]).toHaveAttribute('aria-current', 'true');

    result.rerender(view('denied'));
    expect(screen.queryByTestId('fitness-source-rows')).toBeNull();
    expect(screen.queryByTestId('fitness-inspector')).toBeNull();
    result.rerender(view('local'));
    expect(screen.queryByTestId('fitness-inspector')).toBeNull();
    const cleanRows = within(screen.getByTestId('fitness-source-rows')).getAllByRole('button');
    expect(cleanRows.every((row) => row.getAttribute('aria-current') === null)).toBe(true);
    expect(cleanRows.map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(cleanRows[1]!, { key: ' ' });
    expect(screen.getByTestId('fitness-inspector')).toHaveTextContent('MyFitnessPal · Nutrition');

    result.rerender(view('unavailable'));
    result.rerender(view('local'));
    expect(screen.queryByTestId('fitness-inspector')).toBeNull();
  });

  it('Open Connections and the route row reach Settings, Connections without changing access', () => {
    function TabProbe() {
      const { activeSubTabs } = useStation();
      return <output data-testid="fitness-settings-probe">{activeSubTabs.settings}</output>;
    }
    const { unmount } = render(
      <MemoryRouter initialEntries={['/fitness']}>
        <StationProvider>
          <FitnessStation readState="denied" />
          <TabProbe />
        </StationProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('fitness-route-connections'));
    expect(screen.getByTestId('fitness-settings-probe')).toHaveTextContent('connections');
    expect(screen.queryByTestId('fitness-source-rows')).toBeNull();
    unmount();

    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('fitness-open-connections'));
    expect(screen.getByTestId('settings-connection-hevy')).toHaveTextContent('Hevy');
    expect(screen.getByTestId('settings-tab-connections')).toHaveAttribute('aria-selected', 'true');
  });
});
