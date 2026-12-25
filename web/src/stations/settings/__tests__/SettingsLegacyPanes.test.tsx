import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { HARNESS_SPECS } from '../../../data/harnesses';
import * as settingsSelection from '../settingsSelection';

const WEB_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const LEGACY_PAGES = [
  {
    id: 'wallpaper',
    label: 'Wallpaper',
    rows: [{ id: 'backdrop', label: 'Backdrop' }],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    rows: [
      { id: 'allow-notifications', label: 'Allow notifications' },
      { id: 'agent-updates', label: 'Agent updates' },
      { id: 'task-activity', label: 'Task activity' },
      { id: 'sounds', label: 'Sounds' },
      { id: 'notification-style', label: 'Notification style' },
      { id: 'show-previews', label: 'Show previews' },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy & Security',
    rows: [
      { id: 'analytics', label: 'Analytics' },
      { id: 'share-diagnostics', label: 'Share diagnostic information' },
      { id: 'local-data', label: 'Local data' },
      { id: 'permissions', label: 'Permissions' },
      { id: 'security', label: 'Security' },
      { id: 'data-storage', label: 'Data storage' },
    ],
  },
  {
    id: 'about',
    label: 'About',
    rows: [
      { id: 'open-source-licenses', label: 'Open-source licenses' },
      { id: 'grok-antigravity', label: 'Grok and AGY marks' },
    ],
  },
] as const;

function settingsHeading(): HTMLElement {
  const body = screen.getByTestId('settings-body');
  const heading = body.querySelector('h2');
  if (!heading) throw new Error('Settings region heading missing');
  return heading;
}

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('Settings legacy panes (restored)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-theme');
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  for (const page of LEGACY_PAGES) {
    it(`fresh load /settings?settings=${page.id} renders the ${page.label} pane, not General`, () => {
      renderAt(`/settings?settings=${page.id}`);
      expect(settingsHeading()).toHaveTextContent(page.label);
      expect(screen.queryByTestId('settings-general-rows')).toBeNull();
      expect(screen.getByTestId(`settings-tab-${page.id}`)).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId(`menubar-word-${page.id}`)).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId(`menubar-word-${page.id}`)).toHaveTextContent(page.label);
      expect(screen.getByTestId(`settings-${page.id}-source`)).toHaveAttribute('data-region', page.id);
      const rows = screen.getByTestId(`settings-${page.id}-rows`);
      expect(Array.from(rows.querySelectorAll('dt')).map((el) => el.textContent)).toEqual(
        page.rows.map((row) => row.label),
      );
      for (const row of page.rows) {
        expect(screen.getByTestId(`settings-${page.id}-row-${row.id}`)).toHaveTextContent(row.label);
      }
    });
  }

  it('keeps the existing five tabs plus four legacy tabs and retains General fallback for unknown keys', () => {
    const view = renderAt('/settings');
    for (const id of ['general', 'appearance', 'harnesses', 'stations', 'connections']) {
      expect(screen.getByTestId(`settings-tab-${id}`)).toBeInTheDocument();
    }
    for (const page of LEGACY_PAGES) {
      expect(screen.getByTestId(`settings-tab-${page.id}`)).toBeInTheDocument();
    }
    expect(settingsHeading()).toHaveTextContent('Harnesses');
    view.unmount();

    renderAt('/settings?settings=not-a-page');
    expect(settingsHeading()).toHaveTextContent('General');
    expect(screen.getByTestId('settings-tab-general')).toHaveAttribute('aria-selected', 'true');
  });

  it('selects legacy panes from tabs, writes ?settings=, updates menu words, and preserves URL and optics state', () => {
    localStorage.setItem('vetaos.v4.theme', 'light');
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    window.history.replaceState({}, '', '/settings?life=today&foo=bar');
    renderAt('/settings?settings=general&life=today&foo=bar');

    for (const page of LEGACY_PAGES) {
      fireEvent.click(screen.getByTestId(`settings-tab-${page.id}`));
      expect(settingsHeading()).toHaveTextContent(page.label);
      expect(new URLSearchParams(window.location.search).get('settings')).toBe(page.id);
      expect(screen.getByTestId(`settings-tab-${page.id}`)).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId(`settings-tab-${page.id}`)).toHaveAttribute('tabindex', '0');
      expect(screen.getByTestId(`menubar-word-${page.id}`)).toHaveAttribute('aria-pressed', 'true');
      for (const other of ['general', 'appearance', 'harnesses', 'stations', 'connections']) {
        expect(screen.getByTestId(`settings-tab-${other}`)).toHaveAttribute('aria-selected', 'false');
        expect(screen.getByTestId(`menubar-word-${other}`)).toHaveAttribute('aria-pressed', 'false');
      }
      expect(new URLSearchParams(window.location.search).get('life')).toBe('today');
      expect(new URLSearchParams(window.location.search).get('foo')).toBe('bar');
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(document.documentElement.dataset.motion).toBe('reduced');
      expect(localStorage.getItem('vetaos.v4.theme')).toBe('light');
      expect(localStorage.getItem('vetaos.v3.reducedMotion')).toBe('true');
    }
  });

  it('drives the settings anchor selection for direct load and tab change', () => {
    const selectSpy = vi.spyOn(settingsSelection, 'selectSettings');
    const focusSpy = vi.spyOn(settingsSelection, 'focusSettingsAnchor');
    const clearSpy = vi.spyOn(settingsSelection, 'clearSettingsAnchor');

    const view = renderAt('/settings?settings=privacy');
    expect(selectSpy).toHaveBeenCalledWith('settings-page-privacy');
    expect(focusSpy).toHaveBeenCalledWith('settings-page-privacy');

    selectSpy.mockClear();
    focusSpy.mockClear();
    fireEvent.click(screen.getByTestId('settings-tab-about'));
    expect(selectSpy).toHaveBeenCalledWith('settings-page-about');
    expect(focusSpy).toHaveBeenCalledWith('settings-page-about');

    view.unmount();
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it('keyboard roving tabs reach the four legacy panes in order before Connections', () => {
    renderAt('/settings');
    const stationsTab = screen.getByTestId('settings-tab-stations');
    stationsTab.focus();
    fireEvent.keyDown(stationsTab, { key: 'ArrowRight' });
    expect(screen.getByTestId('settings-tab-wallpaper')).toHaveFocus();

    fireEvent.keyDown(screen.getByTestId('settings-tab-wallpaper'), { key: 'Enter' });
    expect(settingsHeading()).toHaveTextContent('Wallpaper');
    expect(new URLSearchParams(window.location.search).get('settings')).toBe('wallpaper');
    expect(screen.getByTestId('settings-tab-wallpaper')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('settings-tab-wallpaper')).toHaveAttribute('tabindex', '0');
    expect(stationsTab).toHaveAttribute('tabindex', '-1');

    const hops = [
      ['wallpaper', 'notifications', 'Notifications'],
      ['notifications', 'privacy', 'Privacy & Security'],
      ['privacy', 'about', 'About'],
    ] as const;
    for (const [from, to, label] of hops) {
      const fromTab = screen.getByTestId(`settings-tab-${from}`);
      fromTab.focus();
      fireEvent.keyDown(fromTab, { key: 'ArrowRight' });
      expect(screen.getByTestId(`settings-tab-${to}`)).toHaveFocus();
      fireEvent.keyDown(screen.getByTestId(`settings-tab-${to}`), { key: 'Enter' });
      expect(settingsHeading()).toHaveTextContent(label);
      expect(screen.getByTestId(`settings-tab-${to}`)).toHaveAttribute('aria-selected', 'true');
    }

    const aboutTab = screen.getByTestId('settings-tab-about');
    aboutTab.focus();
    fireEvent.keyDown(aboutTab, { key: 'ArrowRight' });
    expect(screen.getByTestId('settings-tab-connections')).toHaveFocus();
  });

  it('never ships removed vendor credits, fake On/Off values, current-session reads, or fake controls', () => {
    for (const page of LEGACY_PAGES) {
      const view = renderAt(`/settings?settings=${page.id}`);
      const body = screen.getByTestId('settings-body');
      const text = body.textContent ?? '';
      expect(text, page.id).not.toMatch(/PuruVJ|macos-web|rdev|liquid-glass-react/i);
      // The sound page has a real mixer. Its rows for alerts still say no value that is not there.
      const rows = screen.getByTestId(`settings-${page.id}-rows`);
      expect(rows.textContent, page.id).not.toMatch(/\b(On|Off)\b/);
      if (page.id !== 'notifications') expect(text, page.id).not.toMatch(/\b(On|Off)\b/);
      expect(text, page.id).not.toMatch(/current session|as of/i);
      const controls = [...body.querySelectorAll('input, [role="switch"], [role="checkbox"], button')];
      if (page.id === 'notifications') {
        // Each control there belongs to the mixer or to a sound, and does what it says (see SettingsNew.test.tsx).
        expect(controls.filter((control) => !/^settings-sound-/.test(control.getAttribute('data-testid') ?? ''))).toEqual([]);
        expect(rows.querySelectorAll('input, button')).toHaveLength(0);
      } else expect(controls).toHaveLength(0);
      const source = screen.getByTestId(`settings-${page.id}-source`);
      expect(source.textContent, page.id).not.toMatch(/local preferences|current session|as of/i);
      expect(source.getAttribute('data-state'), page.id).not.toMatch(/local/i);
      view.unmount();
    }
  });

  it('About shows verified shipped attribution and a root-relative notice link that resolves across /, /settings, and /settings/', () => {
    renderAt('/settings?settings=about');
    const link = screen.getByTestId('settings-about-license-link');
    const href = link.getAttribute('href') ?? '';
    const bases = [
      'http://127.0.0.1:4173/',
      'http://127.0.0.1:4173/settings',
      'http://127.0.0.1:4173/settings/',
    ];
    for (const base of bases) {
      const resolved = new URL(href, base);
      expect(resolved.origin, base).toBe('http://127.0.0.1:4173');
      expect(resolved.pathname, base).toBe('/LICENSES/THIRD_PARTY.md');
      expect(
        existsSync(join(WEB_ROOT, 'public', decodeURIComponent(resolved.pathname))),
        base,
      ).toBe(true);
    }
    expect(href).toBe('/LICENSES/THIRD_PARTY.md');
    expect(href).not.toMatch(/^[a-z][a-z0-9+.-]*:|^\/\//i);
    expect(link).toHaveTextContent('View third-party notices');
    const metadata = readFileSync(join(WEB_ROOT, 'src', 'data', 'settings.ts'), 'utf8');
    expect(metadata).toContain("href: './LICENSES/THIRD_PARTY.md'");

    expect(screen.getByTestId('settings-about-row-open-source-licenses')).toHaveTextContent(
      'Open-source licenses',
    );
    expect(screen.getByTestId('settings-about-row-grok-antigravity')).toHaveTextContent(
      '@lobehub/icons-static-svg · MIT',
    );
    expect(screen.getByTestId('settings-about-rows')).not.toHaveTextContent(
      /Version|Platform|Workspace|Runtime|Preferences/,
    );

    const notices = readFileSync(join(WEB_ROOT, 'public', 'LICENSES', 'THIRD_PARTY.md'), 'utf8');
    expect(notices).toContain('@lobehub/icons-static-svg (MIT)');
    expect(notices).toContain('PuruVJ/macos-web');
    expect(notices).toContain('rdev/liquid-glass-react');
    for (const mark of ['grok', 'antigravity']) {
      expect(existsSync(join(WEB_ROOT, 'public', 'assets', 'harness-logos', `${mark}.svg`))).toBe(true);
      expect(notices).toContain(`assets/harness-logos/${mark}.svg`);
    }
    expect(HARNESS_SPECS.map((harness) => harness.id)).toEqual(
      expect.arrayContaining(['grok', 'antigravity']),
    );
    expect(document.body.textContent).not.toMatch(/PuruVJ|macos-web|rdev|liquid-glass-react/i);
  });

  it('denied, empty, and unavailable states hide legacy pane rows and controls', () => {
    for (const state of ['denied', 'empty', 'unavailable'] as const) {
      for (const page of LEGACY_PAGES) {
        window.history.replaceState({}, '', `/settings?settings=${page.id}&readState=${state}`);
        const view = renderAt(`/settings?settings=${page.id}`);
        expect(screen.getByTestId(`settings-${page.id}-state`), `${state}/${page.id}`).toHaveAttribute(
          'data-state',
          state,
        );
        expect(screen.queryByTestId(`settings-${page.id}-rows`)).toBeNull();
        expect(screen.queryByTestId('settings-about-license-link')).toBeNull();
        const stateText = screen.getByTestId(`settings-${page.id}-state`).textContent ?? '';
        for (const row of page.rows) {
          expect(screen.queryByTestId(`settings-${page.id}-row-${row.id}`)).toBeNull();
          expect(stateText, `${state}/${page.id}`).not.toContain(row.label);
        }
        view.unmount();
      }
    }
  });

  it('renders legacy panes with no fetch calls and no storage writes', () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('no network')));
    vi.stubGlobal('fetch', fetchSpy);
    const before = JSON.stringify(Object.entries(localStorage));
    renderAt('/settings');
    for (const page of LEGACY_PAGES) {
      fireEvent.click(screen.getByTestId(`settings-tab-${page.id}`));
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(Object.entries(localStorage))).toBe(before);
  });
});
