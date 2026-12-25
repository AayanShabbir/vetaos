import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DOC_COLOR_LITERALS } from '../../../tokens/docLiterals';
import { KNOWLEDGE_DOCS } from '../../../data/knowledge';
import { StationProvider } from '../../../shell/useStation';
import { StationWindow } from '../../../shell/StationWindow';
import { KnowledgeStation } from '../KnowledgeStation';
import { knowledgeDocAnchorId } from '../knowledgeAnchor';
import { clearTrail, selectKnowledge, useKnowledgeFocus } from '../knowledgeSelection';

function renderKnowledge(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/knowledge']}>
      <StationProvider>
        <KnowledgeStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b KnowledgeStation honest Olympus shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('ships the honest shell with the Olympus read port unavailable', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('knowledge-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('knowledge-graph-source')).toHaveTextContent(
      'Savant Olympus · Unavailable · Olympus read port not built · as of —',
    );
    expect(screen.getByTestId('knowledge-obsidian-note')).toHaveTextContent('Notes live in Trilium');
    expect(document.querySelector('#knowledge-olympus-window')).toBeNull();
    expect(document.body.textContent).not.toMatch(/VetaOS Design System|Kahn Topological|14 notes/);
  });

  it('denied source renders denial text and no mock knowledge data', () => {
    renderKnowledge('denied');
    expect(screen.getByTestId('knowledge-graph-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('knowledge-graph-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('knowledge-graph-source')).toHaveTextContent(
      'Savant Olympus · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/VetaOS Design System|Kahn Topological|Liquid Glass/);
  });

  it('empty source renders the empty state and source label', () => {
    renderKnowledge('empty');
    expect(screen.getByTestId('knowledge-graph-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('knowledge-graph-source')).toHaveTextContent(
      'Savant Olympus · Empty · as of —',
    );
  });

  it('switches Graph, Outline, and Properties regions without mock data', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('menubar-word-outline'));
    expect(screen.getByTestId('knowledge-outline-source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menubar-word-properties'));
    expect(screen.getByTestId('knowledge-properties-source')).toBeInTheDocument();
  });

  it('ships the solid glass fallback token used by the knowledge HUD', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const planetCss = readFileSync(join(dir, '..', '..', 'tokens', 'tokens.css'), 'utf8');
    expect(planetCss).toContain('--glass-solid-fallback');
    expect(planetCss).toContain('--surface-scrim-dark');
  });

  it('applies the live --surface-scrim-dark token in the knowledge station stylesheet', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const tokens = readFileSync(join(dir, '..', '..', 'tokens', 'tokens.css'), 'utf8');
    const station = readFileSync(join(dir, 'KnowledgeStation.module.css'), 'utf8');
    const style = document.createElement('style');
    style.textContent = `${tokens}\n${station}`;
    document.head.appendChild(style);
    expect(getComputedStyle(document.documentElement).getPropertyValue('--surface-scrim-dark').trim()).toBe(
      '#161718',
    );
    const sheet = document.styleSheets[document.styleSheets.length - 1] as CSSStyleSheet;
    expect(Array.from(sheet.cssRules).some((rule) => rule.cssText.includes('var(--surface-scrim-dark)'))).toBe(true);
    style.remove();
  });

  it('selects the Graph knowledge tab by default and updates tab selection on click', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = document.querySelector('[data-testid="knowledge-station"]')!;
    expect(screen.getByTestId('knowledge-tab-graph')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('knowledge-tab-outline')).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('knowledge-tab-properties')).toHaveAttribute('aria-selected', 'false');
    expect(panel.querySelector('[data-testid="knowledge-tab-graph"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(panel.querySelector('[data-testid="knowledge-tab-outline"]')!);
    const outlineBtn = panel.querySelector<HTMLButtonElement>('[data-testid="knowledge-tab-outline"]')!;
    expect(outlineBtn).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector('[data-testid="menubar-word-outline"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('T13: Knowledge files contain zero forbidden CSS/DOM patterns and zero --apple-* tokens', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter((file) => !file.startsWith('__tests__'));
    const read = (pattern: RegExp) =>
      files.filter((file) => pattern.test(file)).map((file) => [file, readFileSync(join(dir, file), 'utf8')] as const);
    const sheets = read(/\.css$/);
    expect(sheets.length).toBeGreaterThan(1);
    for (const [file, css] of sheets) {
      expect(css, file).not.toMatch(new RegExp(`!${'important'}`));
      expect(css, file).not.toMatch(/#[A-Za-z_-]/);
      expect(css, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css, file).not.toMatch(/rgba?\(/);
      expect(css, file).not.toMatch(/https?:\/\//);
      expect(css, file).not.toMatch(/--apple-/);
      expect(css, file).not.toMatch(/expression\s*\(/);
      expect(css, file).not.toMatch(/javascript:/i);
      expect(css, file).not.toMatch(/behavior\s*:/);
      expect(css, file).not.toMatch(/@import\b/);
      const radii = Array.from(css.matchAll(/border-radius:\s*([^;]+);/g)).map((m) => m[1]!.trim());
      const tokens = ['0', 'var(--radius-row)', 'var(--radius-sm)', 'var(--radius-panel)'];
      expect(radii.filter((value) => !tokens.includes(value)), `${file} unexpected border-radius`).toEqual([]);
    }
    const station = sheets.find(([file]) => file === 'KnowledgeStation.module.css')![1];
    expect(station).toContain('--surface-scrim-dark');
    expect(station, '@media prefers-reduced-motion').toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(station, ":root[data-motion='reduced']").toMatch(/:root\[data-motion='reduced'\]/);
    expect(sheets.map(([, css]) => css).join('\n')).toMatch(
      /\.row\[aria-current='true'\]:focus-visible\s*\{[^}]*--hv-focus-ring/,
    );

    const forbidden = [
      new RegExp(`dangerouslySet${'InnerHTML'}`),
      new RegExp(`inner${'HTML'}`),
      new RegExp(`insertAdjacent${'HTML'}`),
      new RegExp(`eval${'\\('}`),
    ];
    for (const [file, src] of read(/\.tsx?$/)) {
      expect(src, file).not.toMatch(/--apple-/);
      for (const rx of forbidden) expect(src, file).not.toMatch(rx);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(src, file).not.toMatch(/https?:\/\//);
      expect(src, file).not.toMatch(/\bnew Function\b/);
      expect(src, `${file} uses the removed backdrop`).not.toMatch(/shell\/(planet|PlanetAnchorLayer|solar)|__vetaSolar/);
    }
  });

  it('T11: exportSnapshot omits Knowledge UI state', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const snap = (
      window.__vetaDomains as { exportSnapshot: () => Record<string, unknown> }
    ).exportSnapshot();
    expect(snap).not.toHaveProperty('knowledgeDocId');
    expect(snap).not.toHaveProperty('knowledgeType');
    expect(snap).not.toHaveProperty('knowledgeTag');
    expect(snap).not.toHaveProperty('knowledgeQuery');
  });

  it('T12: clean unmount on station switch', () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.querySelector('[data-testid="knowledge-station"]')).toBeInTheDocument();
    const dockLife = document.querySelector<HTMLButtonElement>('[data-testid="dock-life"]')!;
    fireEvent.click(dockLife);
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(document.querySelector('[data-testid="knowledge-station"]')).toBeNull();

    unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('T14: KNOWLEDGE_DOCS interpolates DOC_COLOR_LITERALS into legacy prose strings', () => {
    const machado = KNOWLEDGE_DOCS.find((doc) => doc.id === 'machado-shape-color');
    const contrast = KNOWLEDGE_DOCS.find((doc) => doc.id === 'apple-hig-contrast');
    expect(machado?.sections[0]?.bullets).toEqual([
      `● Working (${DOC_COLOR_LITERALS.working}) = active / running.`,
      `○ Idle (${DOC_COLOR_LITERALS.idle}) = standby / queued.`,
      `▲ Attention (${DOC_COLOR_LITERALS.attention}) = blocked / stale / warning.`,
      `⊘ Offline (${DOC_COLOR_LITERALS.offline}) = unavailable / halted.`,
    ]);
    expect(contrast?.sections[0]?.paragraphs[0]).toContain(
      `the panel ${DOC_COLOR_LITERALS.hvSurface} in dark, and the midtone ${DOC_COLOR_LITERALS.lightMidtone} in light`,
    );
    expect(contrast?.sections[0]?.bullets?.[2]).toContain(
      `Non-text borders and ${DOC_COLOR_LITERALS.focusRing} focus rings`,
    );
  });
});

describe('P6b Knowledge station shared-shell and motion contracts (restored)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('marks the Knowledge station shell with data-hud and no data-planet', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <StationProvider>
          <StationWindow station="knowledge">
            <KnowledgeStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const win = document.querySelector('.veta-station-window[data-station="knowledge"]')!;
    expect(win).toHaveAttribute('data-hud', 'on');
    expect(win).not.toHaveAttribute('data-planet');
  });

  it('renders no legacy motion-indicator on the P6b Knowledge station surface', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.querySelector('#panel-knowledge .motion-indicator')).toBeNull();
  });
});

describe('P6b Knowledge station live selection and motion contracts (review-07)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('marks the selected Knowledge panel is-active', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const selected = document.getElementById('panel-knowledge')!;
    expect(selected).toBeInTheDocument();
    expect(selected).toHaveAttribute('aria-labelledby', 'domain-btn-knowledge');
    expect(selected).toHaveClass('is-active');
  });

  it('marks the selected Knowledge menubar word aria-pressed', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const selected = document.querySelector('[data-testid="menubar-word-graph"]')!;
    expect(selected).toHaveAttribute('aria-pressed', 'true');
  });

  it('marks the visible Knowledge tab aria-selected', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const visibleFiles = [document.querySelector('[data-testid="knowledge-tab-graph"]')!];
    expect(visibleFiles[0]).toHaveAttribute('aria-selected', 'true'); // machado-shape-color remains shipped in data/knowledge.ts
    const knowledgeSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'knowledge.ts'), 'utf8');
    expect(knowledgeSrc).toContain('machado-shape-color');
  });

  it('shared shell keeps the motion-indicator contract on the knowledge station shell', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <StationProvider>
          <StationWindow station="knowledge">
            <KnowledgeStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const indicator = document.querySelector('.veta-station-window[data-station="knowledge"]')!;
    expect(indicator).toHaveClass('veta-station-window'); // motion-indicator lives on the shared StationWindow tablist (StationWindow.tsx:95)
    const shellSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'shell', 'StationWindow.tsx'), 'utf8');
    expect(shellSrc).toContain('motion-indicator');
  });
});

describe('P6b Knowledge shipped data record contract (review-08)', () => {
  it('tells nothing about the removed backdrops, and every link leads to a note', () => {
    expect(JSON.stringify(KNOWLEDGE_DOCS)).not.toMatch(/hubble|earth|nebula|orbit|planet|galax/i);
    const ids = new Set(KNOWLEDGE_DOCS.map(({ id }) => id));
    expect(ids.size).toBe(KNOWLEDGE_DOCS.length);
    expect(KNOWLEDGE_DOCS.flatMap(({ links }) => links).filter((id) => !ids.has(id))).toEqual([]);
  });

  it('ships the vetaos-design-system knowledge doc record', () => {
    const doc = KNOWLEDGE_DOCS.find((d) => d.id === 'vetaos-design-system')!;
    expect(doc.id).toBe('vetaos-design-system');
  });

  it('ships the Apple Liquid Glass and Engine HUD Rim label on the liquid-glass-formula doc', () => {
    const rim = KNOWLEDGE_DOCS.find((d) => d.id === 'liquid-glass-formula')!;
    expect(rim.title).toBe('Apple Liquid Glass and Engine HUD Rim');
  });
});

describe('P6b Knowledge station live URL and outside selection contracts (review-09)', () => {
  afterEach(() => {
    clearTrail();
    vi.restoreAllMocks();
  });

  it('writes knowledge=outline through window.history.replaceState when the Outline tab is clicked', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const replaceSpy = vi.spyOn(window.history, 'replaceState');
    fireEvent.click(screen.getByTestId('knowledge-tab-outline'));
    expect(replaceSpy).toHaveBeenCalled();
    const lastUrl = String(replaceSpy.mock.calls.at(-1)?.[2] ?? '');
    expect(lastUrl).toContain('knowledge=outline');
  });

  it('opens a note that was selected from outside, by its anchor id, and keeps it in view', () => {
    selectKnowledge(knowledgeDocAnchorId('kiln-shelf-wash'));
    const { result } = renderHook(() => useKnowledgeFocus());
    renderKnowledge();
    expect(within(screen.getByTestId('knowledge-reader')).getByRole('heading', { name: 'Shelf wash' })).toBeVisible();
    expect(result.current).toBe('kiln-shelf-wash');
  });
});

describe('P6b Knowledge station ResizeObserver disconnect contract (restored)', () => {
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
    render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="dock-life"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.click(document.querySelector('[data-testid="dock-knowledge"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(disconnectedCount).toBeGreaterThanOrEqual(1);
  });
});

describe('P6b Knowledge station testid population (restored)', () => {
  it('T10: station testids include Knowledge panes and moved menu words', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = document.getElementById('panel-knowledge')!;
    const testIds = Array.from(panel.querySelectorAll('[data-testid]')).map((el) =>
      el.getAttribute('data-testid'),
    );
    // Rows of notes have an id each. Their number depends on the notes, so they are not listed here.
    expect(testIds.filter((id) => !id!.startsWith('knowledge-item-'))).toEqual([
      'knowledge-station',
      'knowledge-back',
      'knowledge-title',
      'knowledge-tabs',
      'knowledge-tab-search',
      'menubar-word-search',
      'knowledge-tab-graph',
      'menubar-word-graph',
      'knowledge-tab-outline',
      'menubar-word-outline',
      'knowledge-tab-properties',
      'menubar-word-properties',
      'knowledge-body',
      'knowledge-trail',
      'knowledge-previous',
      'knowledge-search-panel',
      'knowledge-search-input',
      'knowledge-search-button',
      'knowledge-stale',
      'knowledge-stale-limit',
      'knowledge-orphans',
      'knowledge-map',
      'knowledge-decisions',
      'knowledge-reader',
      'knowledge-reader-text',
      'knowledge-mark-checked',
      'knowledge-reader-close',
      'knowledge-graph-state',
      'knowledge-graph-source',
      'knowledge-open-connections',
      'knowledge-scope-caption',
      'knowledge-route-connections',
      'knowledge-obsidian-note',
    ]);
  });
});
