import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { HARNESS_SPECS } from '../../../data/harnesses';
import { StationProvider, useStation } from '../../../shell/useStation';
import { StationWindow } from '../../../shell/StationWindow';
import { PlanetAnchorLayer } from '../../../shell/PlanetAnchorLayer';
import { SettingsStation } from '../SettingsStation';
import { settingsStyles } from '../index';
import * as settingsSelection from '../settingsSelection';
import {
  clearSettingsAnchor,
  focusSettingsAnchor,
  selectSettings,
  useSettingsSelection,
} from '../settingsSelection';

function renderSettings(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <StationProvider>
        <SettingsStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b SettingsStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders General, Appearance, Harnesses, Stations, and Connections tabs', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('settings-station')).toHaveAttribute('data-station-state', 'local');
    const panel = document.getElementById('panel-settings')!;
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveAttribute('aria-labelledby', 'domain-btn-settings');
    for (const word of ['general', 'appearance', 'harnesses', 'stations']) {
      expect(screen.getByTestId(`menubar-word-${word}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('settings-tab-connections')).toBeInTheDocument();
    expect(screen.getByTestId('settings-harness-rows')).toBeInTheDocument();
    expect(screen.getByTestId('settings-harnesses-source')).toHaveTextContent(
      'VetaOS built-in roster · Static list · not live status',
    );
  });

  it('Appearance exposes theme and glass controls with local preferences', () => {
    render(
      <MemoryRouter initialEntries={['/settings?settings=appearance']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('settings-theme-light'));
    expect(document.documentElement.dataset.theme).toBe('light');
    fireEvent.click(screen.getByTestId('settings-glass-solid'));
    expect(document.documentElement.dataset.glass).toBe('solid');
  });

  it('Connections lists the decision sources read-only with no connect controls', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('settings-tab-connections'));
    expect(screen.getByTestId('settings-connection-brightspace')).toHaveTextContent(
      'Brightspace via MCPHub',
    );
    expect(screen.getByTestId('settings-connection-hevy')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-myfitnesspal')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-fitdays')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-alpaca')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-savant-olympus')).toHaveTextContent(
      'Not connected',
    );
    expect(screen.getByTestId('settings-connections-note')).toHaveTextContent(
      'Connection status is not tracked yet. Sources VetaOS will read:',
    );
    expect(screen.getByTestId('settings-connections-note')).not.toHaveTextContent(
      new RegExp(['connectors', 'inventory'].join('-')),
    );
    expect(screen.queryByRole('button', { name: /connect/i })).toBeNull();
  });

  it('Harnesses come only from the static roster and never from engineStore or demo state', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'SettingsStation.tsx'),
      'utf8',
    );
    expect(source).not.toMatch(/useEngine|DEMO_SNAPSHOT|engineStore/);
    renderSettings();
    expect(screen.getByTestId('settings-harness-rows').children).toHaveLength(HARNESS_SPECS.length);
    expect(document.querySelectorAll('[data-testid^="settings-harness-unavailable-"]')).toHaveLength(0);
  });

  it('denied source hides settings data and shows denial text', () => {
    renderSettings('denied');
    expect(screen.getByTestId('settings-harnesses-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('settings-harnesses-source')).toHaveTextContent(
      'VetaOS built-in roster · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/Claude Opus|GPT-6\.1|Hermes Agent/);
    for (const harness of HARNESS_SPECS) {
      expect(document.body.textContent).not.toContain(harness.name);
      expect(document.body.textContent).not.toContain(harness.model);
    }
    expect(document.querySelector('[data-harness-sprite]')).toBeNull();
    expect(screen.queryByTestId('settings-harness-rows')).toBeNull();
  });

  it('empty source renders the empty state and source label', () => {
    renderSettings('empty');
    expect(screen.getByTestId('settings-harnesses-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('settings-harnesses-source')).toHaveTextContent(
      'VetaOS built-in roster · Empty · as of —',
    );
  });

  it('reaches Settings from the solar shell and Back restores focus', () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-settings'));
    expect(document.documentElement.dataset.domain).toBe('settings');
    fireEvent.click(screen.getByTestId('settings-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });

  it('marks the menu bar word for the active settings page', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('settings-tab-appearance'));
    expect(new URLSearchParams(window.location.search).get('settings')).toBe('appearance');
    expect(screen.getByTestId('settings-title')?.textContent).toBe('Settings');
    expect(document.querySelector('[data-testid="menubar-word-appearance"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    for (const word of ['general', 'harnesses', 'stations', 'connections']) {
      expect(document.querySelector(`[data-testid="menubar-word-${word}"]`)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
  });

  it('T9: Settings files contain zero forbidden CSS/DOM patterns and zero --apple-* tokens', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const cssFiles = ['SettingsStation.module.css', 'SettingsEngine.module.css'];
    for (const file of cssFiles) {
      const css = readFileSync(join(dir, file), 'utf8');
      expect(css, file).not.toMatch(new RegExp(`!${'important'}`));
      expect(css, file).not.toMatch(/#[A-Za-z_-]/);
      expect(css, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css, file).not.toMatch(/rgba?\(/);
      expect(css, file).not.toMatch(/https?:\/\//);
      expect(css, file).not.toMatch(/--apple-/);
    }

    const forbidden = [
      new RegExp(`dangerouslySet${'InnerHTML'}`),
      new RegExp(`inner${'HTML'}`),
      new RegExp(`insertAdjacent${'HTML'}`),
      new RegExp(`eval${'\\('}`),
    ];
    const tsxFiles = [
      'SettingsStation.tsx',
      'settingsAnchor.ts',
      'settingsSelection.ts',
      'index.ts',
    ];
    for (const file of tsxFiles) {
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src, file).not.toMatch(/--apple-/);
      expect(src, file).not.toMatch(forbidden[0]!);
      expect(src, file).not.toMatch(forbidden[1]!);
      expect(src, file).not.toMatch(forbidden[2]!);
      expect(src, file).not.toMatch(forbidden[3]!);
    }
    for (const file of ['SettingsStation.module.css']) {
      const css = readFileSync(join(dir, file), 'utf8');
      expect(css).not.toMatch(new RegExp(`!${'important'}`));
      expect(css).not.toMatch(/#[A-Za-z_-]/);
      expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css).not.toMatch(/rgba?\(/);
      expect(css).not.toMatch(/https?:\/\//);
      expect(css).not.toMatch(/--apple-/);
    }
    for (const file of ['SettingsStation.tsx']) {
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src).not.toMatch(/--apple-/);
      for (const rx of forbidden) {
        expect(src).not.toMatch(rx);
      }
    }
  });

  it('T4: Appearance switches toggle useOptics reducedMotion and reduceTransparency', () => {
    render(
      <MemoryRouter initialEntries={['/settings?settings=appearance']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const motionSwitch = screen.getByTestId('settings-toggle-reduced-motion');
    const transparencySwitch = screen.getByTestId('settings-toggle-reduced-transparency');

    expect(motionSwitch).toHaveAttribute('aria-checked', 'false');
    expect(transparencySwitch).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(motionSwitch);
    expect(motionSwitch).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced');
    expect(localStorage.getItem('vetaos.v3.reducedMotion')).toBe('true');

    fireEvent.click(transparencySwitch);
    expect(transparencySwitch).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.getAttribute('data-transparency')).toBe('reduced');
    expect(localStorage.getItem('vetaos.v4.reduceTransparency')).toBe('true');
  });

  it('T7: exportSnapshot contains no Settings keys', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const snap = (
      window.__vetaDomains as { exportSnapshot: () => Record<string, unknown> }
    ).exportSnapshot();
    const keys = Object.keys(snap).filter((k) => k.toLowerCase().includes('setting'));
    expect(keys).toEqual([]);
  });

  it('T8: clean unmount on station switch', () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.querySelector('[data-testid="settings-station"]')).toBeInTheDocument();
    fireEvent.click(document.querySelector('[data-testid="dock-life"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(document.querySelector('[data-testid="settings-station"]')).toBeNull();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('T12: glass mode buttons update data-glass, storage', () => {
    render(
      <MemoryRouter initialEntries={['/settings?settings=appearance']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const crystalBtn = screen.getByTestId('settings-glass-crystal');
    const frostedBtn = screen.getByTestId('settings-glass-frosted');
    const solidBtn = screen.getByTestId('settings-glass-solid');

    expect(crystalBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.getAttribute('data-glass')).toBe('crystal');

    fireEvent.click(frostedBtn);
    expect(frostedBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.getAttribute('data-glass')).toBe('frosted');
    expect(localStorage.getItem('vetaos.v5.glassMode')).toBe('frosted');

    fireEvent.click(solidBtn);
    expect(solidBtn).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.getAttribute('data-glass')).toBe('solid');
    expect(localStorage.getItem('vetaos.v5.glassMode')).toBe('solid');
  });

  it('T13 (D1: M01/M02/M04): syncs selection/focus on mount/navigation, clears on unmount', () => {
    const selectSpy = vi.spyOn(settingsSelection, 'selectSettings');
    const focusSpy = vi.spyOn(settingsSelection, 'focusSettingsAnchor');
    const clearSpy = vi.spyOn(settingsSelection, 'clearSettingsAnchor');

    const { unmount } = render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(settingsStyles.settingsRoot).toBeTruthy();
    expect(selectSpy).toHaveBeenCalledWith('settings-page-harnesses');
    expect(focusSpy).toHaveBeenCalledWith('settings-page-harnesses');

    selectSpy.mockClear();
    focusSpy.mockClear();

    fireEvent.click(screen.getByTestId('settings-tab-appearance'));
    expect(selectSpy).toHaveBeenCalledWith('settings-page-appearance');
    expect(focusSpy).toHaveBeenCalledWith('settings-page-appearance');

    unmount();
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it('T14 (D1): useSettingsSelection reflects selectSettings, focusSettingsAnchor, and clearSettingsAnchor', () => {
    function SelectionProbe() {
      const { selectedId } = useSettingsSelection();
      return <output data-testid="settings-selection-probe">{selectedId}</output>;
    }

    act(() => {
      selectSettings('settings-page-harnesses');
    });
    const { getByTestId } = render(<SelectionProbe />);
    expect(getByTestId('settings-selection-probe').textContent).toBe('settings-page-harnesses');

    act(() => {
      selectSettings('settings-page-about');
      focusSettingsAnchor('settings-page-about');
    });
    expect(getByTestId('settings-selection-probe').textContent).toBe('settings-page-about');

    act(() => {
      clearSettingsAnchor();
    });
    expect(getByTestId('settings-selection-probe').textContent).toBe('settings-page-about');
  });
});

describe('P6b Settings station shared-shell and tab label contracts (restored)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('marks the Settings station shell with data-hud, data-planet mercury, and data-station settings', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <StationProvider>
          <StationWindow station="settings">
            <SettingsStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const win = document.querySelector('.veta-station-window[data-station="settings"]')!;
    expect(win).toHaveAttribute('data-hud', 'on');
    expect(win).toHaveAttribute('data-planet', 'mercury');
    expect(win).toHaveAttribute('data-station', 'settings');
  });

  it('labels the Appearance tab', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('menubar-word-appearance')).toHaveTextContent('Appearance');
  });
});

describe('P6b Settings anchor layer and selection probe contracts (review-08)', () => {
  afterEach(() => {
    delete window.__vetaSolar;
    vi.unstubAllGlobals();
  });

  it('renders the shared earth-marker-dot under #settings-anchor-layer within the compact top bound', () => {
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
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        if (this.id === 'settings-list') {
          return { left: 88, right: 368, top: 64, bottom: 556, width: 280, height: 492, x: 88, y: 64, toJSON: () => ({}) } as DOMRect;
        }
        if (this.id === 'settings-inspector') {
          return { left: 668, right: 1008, top: 64, bottom: 556, width: 340, height: 492, x: 668, y: 64, toJSON: () => ({}) } as DOMRect;
        }
        if (this.id === 'settings-strip') {
          return { left: 384, right: 652, top: 400, bottom: 556, width: 268, height: 156, x: 384, y: 400, toJSON: () => ({}) } as DOMRect;
        }
        if (this.id === 'settings-mercury-caption') {
          return { left: 384, right: 652, top: 260, bottom: 300, width: 268, height: 40, x: 384, y: 260, toJSON: () => ({}) } as DOMRect;
        }
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      },
    );
    window.__vetaSolar = {
      getAnchor: () => ({ yaw: 0, bearing: 0, restYaw: 0, anchor: { lat: -54, lon: 0 } }),
    } as unknown as typeof window.__vetaSolar;
    render(
      <>
        <div id="settings-mercury-caption" />
        <PlanetAnchorLayer
          prefix="settings"
          selectedId="settings-page-about"
          tabLabels={{}}
          compactGapDiameter
          pinDetail={{ value: '9 ITEMS', delta: 'CRYSTAL', tone: 'neutral', badge: 'ABT' }}
        />
      </>,
    );
    act(() => {
      flushRaf(16);
    });
    const dot = document.querySelector<HTMLElement>('#settings-anchor-layer .earth-marker-dot');
    expect(dot).toBeInTheDocument();
    const topPx = Number.parseFloat(dot!.style.top);
    expect(topPx).toBeLessThanOrEqual(246);
    rectSpy.mockRestore();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
  });

  it('useSettingsSelection reflects selection state through a probe variable', () => {
    function Probe() {
      const { selectedId } = useSettingsSelection();
      return <output data-testid="settings-selection-probe">{selectedId}</output>;
    }
    act(() => {
      selectSettings('settings-page-harnesses');
    });
    const { getByTestId } = render(<Probe />);
    const probe = getByTestId('settings-selection-probe');
    expect(probe.textContent).toBe('settings-page-harnesses');
    act(() => {
      selectSettings('settings-page-about');
      focusSettingsAnchor('settings-page-about');
    });
    expect(probe.textContent).toBe('settings-page-about');
    act(() => {
      clearSettingsAnchor();
    });
    expect(probe.textContent).toBe('settings-page-about');
  });
});

describe('P6b Settings live URL contract (review-09)', () => {
  it('writes settings=stations through window.history.replaceState when the Stations tab is clicked', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('settings-tab-stations'));
    expect(screen.getByTestId('settings-station')).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get('settings')).toBe('stations');
  });
});

describe('P6b Settings live URL wallpaper contract (restored)', () => {
  it('writes settings=wallpaper through the live station sub-tab URL writer', () => {
    function WallpaperProbe() {
      const { selectSubTab } = useStation();
      return (
        <button type="button" onClick={() => selectSubTab('settings', 'wallpaper')}>
          set-settings-wallpaper
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <StationProvider>
          <WallpaperProbe />
        </StationProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('set-settings-wallpaper'));
    expect(new URLSearchParams(window.location.search).get('settings')).toBe('wallpaper');
  });
});

describe('G08 Harnesses read-only slice', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders K5 roster rows, honest counts, and model labels marked Label only', () => {
    renderSettings();
    expect(screen.getByTestId('settings-harness-count')).toHaveTextContent('9 listed · approval status unknown');
    expect(screen.getByTestId('settings-harness-count')).not.toHaveTextContent(/0 approved/);
    expect(screen.getByTestId('settings-harnesses-source')).toHaveTextContent(
      'VetaOS built-in roster · Static list · not live status',
    );
    expect(document.body.textContent).not.toMatch(/Example data/i);
    const row = screen.getByTestId('settings-harness-claude');
    const button = row.querySelector('button')!;
    expect(button).toHaveAccessibleName(/Claude.*Claude Opus.*Label only.*Unverified.*Not yet probed/);
    expect(button).toHaveAttribute('tabindex', '0');
    expect(screen.getByTestId('settings-harness-codex').querySelector('button')).toHaveAttribute(
      'tabindex',
      '-1',
    );
    expect(screen.getByTestId('settings-harness-rows').textContent).not.toMatch(/Workstation|mapped|approved: 1/i);
  });

  it('selects a row to show K6 evidence rows with approval chips and no switches', () => {
    renderSettings();
    fireEvent.click(screen.getByTestId('settings-harness-deepseek').querySelector('button')!);
    const panel = screen.getByRole('complementary', { name: 'DeepSeek' });
    expect(panel).toHaveTextContent('Harness evidence');
    expect(panel).toHaveTextContent('Unverified · not yet probed');
    expect(panel).toHaveTextContent('MODEL LABEL');
    expect(panel).toHaveTextContent('DeepSeek V4');
    expect(panel).toHaveTextContent('Label only');
    expect(panel).toHaveTextContent('ACCOUNT');
    expect(panel).toHaveTextContent('Not linked');
    expect(panel).toHaveTextContent('Requires owner approval');
    expect(panel).toHaveTextContent('LAST PROBE');
    expect(panel).toHaveTextContent('Not yet probed');
    expect(panel).toHaveTextContent('HOST');
    expect(panel.textContent).not.toMatch(/Unavailable|Not reported/);
    expect(panel.textContent).toMatch(/approval status is unknown/i);
    expect(panel.textContent).not.toMatch(/nothing is approved/i);
    expect(panel.textContent).not.toMatch(/Masked|••••|4121|4821|5126|3097/);
    const deepseekRow = screen.getByTestId('settings-harness-deepseek');
    expect(deepseekRow).not.toHaveAttribute('aria-current');
    expect(deepseekRow.querySelector('button')).toHaveAttribute('aria-current', 'true');
    expect(
      screen.getByTestId('settings-harness-rows').querySelectorAll('input, [role="switch"]'),
    ).toHaveLength(0);
    expect(panel.querySelectorAll('input, [role="switch"]')).toHaveLength(0);
  });

  it('supports roving arrow/Home/End selection and Escape returns focus to the selected row', () => {
    renderSettings();
    const buttons = Array.from(
      screen.getByTestId('settings-harness-rows').querySelectorAll('button'),
    );
    buttons[0]!.focus();
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowDown' });
    expect(buttons[1]).toHaveFocus();
    expect(screen.getByTestId('settings-harness-codex').querySelector('button')).toHaveAttribute(
      'aria-current',
      'true',
    );
    fireEvent.keyDown(buttons[1]!, { key: 'End' });
    expect(buttons[8]).toHaveFocus();
    expect(screen.getByTestId('settings-harness-hermes').querySelector('button')).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(buttons[8]).toHaveAttribute('tabindex', '0');
    expect(buttons[0]).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(buttons[8]!, { key: 'Home' });
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowUp' });
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(buttons[0]!, { key: 'Enter' });
    expect(screen.getByRole('complementary', { name: 'Claude' })).toBeInTheDocument();
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(buttons[0]!, { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'Claude' })).toBeNull();
    expect(buttons[0]).toHaveFocus();
    expect(screen.getByTestId('settings-harness-claude').querySelector('button')).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('routes from the denied state to Connections without showing harness data', () => {
    function TabProbe() {
      const { activeSubTabs } = useStation();
      return <output data-testid="settings-subtab-probe">{activeSubTabs.settings}</output>;
    }
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <StationProvider>
          <SettingsStation readState="denied" />
          <TabProbe />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('settings-harness-rows')).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.getByTestId('settings-harnesses-state')).toHaveTextContent(
      'No harnesses are shown and no cached fallback is used.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open Connections' }));
    expect(screen.getByTestId('settings-subtab-probe')).toHaveTextContent('connections');
  });

  it('summary panel reports approval state as unknown instead of zero approved', () => {
    renderSettings();
    const summary = screen.getByRole('complementary', { name: 'Built-in harness roster' });
    expect(summary.textContent).not.toMatch(/0 harnesses|0 approved/i);
    expect(summary.textContent).toMatch(/APPROVED\s*Unknown/);
    expect(summary.textContent).toMatch(/approval status is unknown/i);
  });

  it('labels the harness unavailable state without local-preferences copy', () => {
    renderSettings('unavailable');
    const source = screen.getByTestId('settings-harnesses-source');
    expect(source).toHaveTextContent(
      'VetaOS built-in roster · Unavailable · built-in roster unavailable',
    );
    expect(source).not.toHaveTextContent(/local preferences/i);
  });

  it('tabs use roving tabindex with arrow keys and manual activation', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const harnessTab = screen.getByTestId('settings-tab-harnesses');
    const stationsTab = screen.getByTestId('settings-tab-stations');
    harnessTab.focus();
    fireEvent.keyDown(harnessTab, { key: 'ArrowRight' });
    expect(stationsTab).toHaveFocus();
    expect(screen.getByTestId('settings-harness-rows')).toBeInTheDocument();
    fireEvent.keyDown(stationsTab, { key: 'Enter' });
    expect(new URLSearchParams(window.location.search).get('settings')).toBe('stations');
    expect(screen.getByTestId('settings-tab-stations')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('settings-tab-harnesses')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('settings-tab-stations')).toHaveAttribute('tabindex', '0');
  });
});

describe('P6b Settings station testid population (restored)', () => {
  it('station testids include the moved menu words', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = document.getElementById('panel-settings')!;
    const testIds = Array.from(panel.querySelectorAll('[data-testid]')).map((el) =>
      el.getAttribute('data-testid'),
    );
    expect(testIds.sort()).toEqual([
      'menubar-word-about',
      'menubar-word-appearance',
      'menubar-word-connections',
      'menubar-word-general',
      'menubar-word-harnesses',
      'menubar-word-notifications',
      'menubar-word-privacy',
      'menubar-word-stations',
      'menubar-word-wallpaper',
      'settings-back',
      'settings-body',
      'settings-harness-antigravity',
      'settings-harness-claude',
      'settings-harness-codex',
      'settings-harness-count',
      'settings-harness-deepseek',
      'settings-harness-gemini',
      'settings-harness-grok',
      'settings-harness-hermes',
      'settings-harness-opencode',
      'settings-harness-perplexity',
      'settings-harness-rows',
      'settings-harnesses-source',
      'settings-station',
      'settings-tab-about',
      'settings-tab-appearance',
      'settings-tab-connections',
      'settings-tab-general',
      'settings-tab-harnesses',
      'settings-tab-notifications',
      'settings-tab-privacy',
      'settings-tab-stations',
      'settings-tab-wallpaper',
      'settings-tabs',
      'settings-title',
    ]);
  });
});
