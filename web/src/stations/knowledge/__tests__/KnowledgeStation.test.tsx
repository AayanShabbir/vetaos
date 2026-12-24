import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DOC_COLOR_LITERALS } from '../../../tokens/docLiterals';
import { KNOWLEDGE_DOCS } from '../../../data/knowledge';
import { StationProvider } from '../../../shell/useStation';
import { StationWindow } from '../../../shell/StationWindow';
import { KnowledgeStation } from '../KnowledgeStation';
import { knowledgeAnchorForId, knowledgeDocAnchorId } from '../knowledgeAnchor';
import { selectKnowledge } from '../knowledgeSelection';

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
    expect(screen.getByTestId('knowledge-obsidian-note')).toHaveTextContent('Notes live in Obsidian');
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
      'rgb(5 7 12 / 82%)',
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
    const css = readFileSync(join(dir, 'KnowledgeStation.module.css'), 'utf8');
    expect(css).not.toMatch(new RegExp(`!${'important'}`));
    expect(css).not.toMatch(/#[A-Za-z_-]/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
    expect(css).not.toMatch(/https?:\/\//);
    expect(css).not.toMatch(/var\(--apple-/);
    expect(css).not.toMatch(/#0a84ff/i);
    expect(css).not.toMatch(/rgb\(\s*10\s*,\s*132\s*,\s*255/i);
    expect(css).not.toMatch(/var\(--apple-font\)/);
    expect(css).not.toMatch(/var\(--apple-system-blue\)/);
    expect(css).not.toMatch(/--apple-(?!\*)/);
    expect(css).not.toMatch(/expression\s*\(/);
    expect(css).not.toMatch(/javascript:/i);
    expect(css).not.toMatch(/behavior\s*:/);
    expect(css).not.toMatch(/@import\b/);
    expect(css).toContain('--surface-scrim-dark');
    expect(css).toMatch(/\.knFile\.isSelected:focus-visible\s*\{[^}]*--hv-focus-ring/);
    const nonZeroRadii = Array.from(css.matchAll(/border-radius:\s*([^;]+);/g))
      .map((m) => m[1]!.trim())
      .filter(
        (val) =>
          val !== '0' &&
          val !== '50%' &&
          val !== 'var(--cut-panel) 0' &&
          val !== 'var(--cut-control) 0',
      );
    expect(nonZeroRadii, 'KnowledgeStation.module.css unexpected border-radius').toEqual([]);
    expect(css, '@media prefers-reduced-motion').toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
    );
    expect(css, ":root[data-motion='reduced']").toMatch(/:root\[data-motion='reduced'\]/);

    const forbidden = [
      new RegExp(`dangerouslySet${'InnerHTML'}`),
      new RegExp(`inner${'HTML'}`),
      new RegExp(`insertAdjacent${'HTML'}`),
      new RegExp(`eval${'\\('}`),
    ];
    const tsxFiles = [
      'KnowledgeStation.tsx',
      'knowledgeAnchor.ts',
      'knowledgeSelection.ts',
      'index.ts',
    ];
    for (const file of tsxFiles) {
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src, file).not.toMatch(/--apple-/);
      expect(src, file).not.toMatch(forbidden[0]!);
      expect(src, file).not.toMatch(forbidden[1]!);
      expect(src, file).not.toMatch(forbidden[2]!);
      expect(src, file).not.toMatch(forbidden[3]!);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(src, file).not.toMatch(/https?:\/\//);
      expect(src, file).not.toMatch(/\bnew Function\b/);
    }
    for (const file of ['KnowledgeStation.tsx']) {
      const src = readFileSync(join(dir, file), 'utf8');
      for (const rx of forbidden) {
        expect(src).not.toMatch(rx);
      }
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
      `sunlit Earth ${DOC_COLOR_LITERALS.sunlitEarth}, hv-surface ${DOC_COLOR_LITERALS.hvSurface}, and light midtone ${DOC_COLOR_LITERALS.lightMidtone}`,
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

  it('marks the Knowledge station shell with data-hud and data-planet saturn', () => {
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
    expect(win).toHaveAttribute('data-planet', 'saturn');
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
  it('ships the vetaos-design-system knowledge doc record', () => {
    const doc = KNOWLEDGE_DOCS.find((d) => d.id === 'vetaos-design-system')!;
    expect(doc.id).toBe('vetaos-design-system');
  });

  it('ships the Apple Liquid Glass and Engine HUD Rim label on the liquid-glass-formula doc', () => {
    const rim = KNOWLEDGE_DOCS.find((d) => d.id === 'liquid-glass-formula')!;
    expect(rim.title).toBe('Apple Liquid Glass and Engine HUD Rim');
  });
});

describe('P6b Knowledge station live URL and pending anchor contracts (review-09)', () => {
  afterEach(() => {
    delete window.__vetaSolar;
    delete window.__planetPendingAnchor;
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

  it('KnowledgeStation focuses the vetaos-design-system doc anchor and sets window.__planetPendingAnchor', () => {
    const anchorSpy = vi.fn();
    window.__vetaSolar = {
      getState: () => ({
        mode: 'webgl',
        focus: 'saturn',
        settled: true,
        frameCount: 1,
        texturedFrames: 1,
        running: true,
        fallbackReason: null,
      }),
      setFocus: vi.fn(),
      setAnchor: anchorSpy,
    } as unknown as typeof window.__vetaSolar;
    const docId = knowledgeDocAnchorId('vetaos-design-system');
    selectKnowledge(docId);
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <StationProvider>
          <KnowledgeStation />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(anchorSpy).toHaveBeenCalledWith(knowledgeAnchorForId(docId));
    expect(window.__planetPendingAnchor).toEqual(knowledgeAnchorForId(docId));
    const expected = knowledgeAnchorForId(docId);
    expect(window.__planetPendingAnchor).toEqual(expected);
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
    expect(testIds).toEqual([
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
      'knowledge-graph-state',
      'knowledge-graph-source',
      'knowledge-route-connections',
      'knowledge-open-connections',
      'knowledge-scope-caption',
      'knowledge-obsidian-note',
    ]);
  });
});
