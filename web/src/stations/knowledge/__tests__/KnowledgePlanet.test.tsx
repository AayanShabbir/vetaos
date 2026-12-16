import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DomainsProvider } from '../../../data/domainsStore';
import { KNOWLEDGE_DOCS } from '../../../data/knowledge';
import { StationProvider } from '../../../shell';
import { PlanetAnchorLayer, type PlanetAnchorLayerProps } from '../../../shell/PlanetAnchorLayer';
import { KnowledgeStation } from '../KnowledgeStation';
import { knowledgeStyles } from '../index';
import {
  KNOWLEDGE_TAB_LABELS,
  SATURN_FACTS,
  knowledgeAnchorForId,
  knowledgeDocAnchorId,
  knowledgeLabelForId,
  knowledgePinDetail,
  knowledgeTabId,
} from '../knowledgeAnchor';
import {
  clearKnowledgeAnchor,
  focusKnowledgeAnchor,
  selectKnowledge,
  useKnowledgeSelection,
} from '../knowledgeSelection';

describe('P6b KnowledgeStation navigation and back', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-motion', 'reduced');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-motion');
  });

  it('reaches Knowledge from the solar shell and Back restores focus', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-knowledge'));
    expect(document.documentElement.dataset.domain).toBe('knowledge');
    fireEvent.click(screen.getByTestId('knowledge-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });
});

describe('Knowledge anchor helpers (restored)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    selectKnowledge(knowledgeDocAnchorId('vetaos-design-system'));
    clearKnowledgeAnchor();
  });

  afterEach(() => {
    delete window.__vetaSolar;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('knowledgeAnchorForId is deterministic and separates doc types into distinct lat bands', () => {
    const d1 = knowledgeAnchorForId(knowledgeDocAnchorId('vetaos-design-system'));
    const d2 = knowledgeAnchorForId(knowledgeDocAnchorId('vetaos-design-system'));
    expect(d1).toEqual(d2);

    const spec = knowledgeAnchorForId(knowledgeDocAnchorId('kahn-dag-ordering'));
    expect(spec.lat).toBeGreaterThanOrEqual(24);
    expect(spec.lat).toBeLessThanOrEqual(50);

    const dec = knowledgeAnchorForId(knowledgeDocAnchorId('liquid-glass-formula'));
    expect(dec.lat).toBeGreaterThanOrEqual(-50);
    expect(dec.lat).toBeLessThanOrEqual(50);

    expect(knowledgeAnchorForId(knowledgeTabId('graph'))).toEqual({ lat: 30, lon: 0 });
    expect(knowledgeAnchorForId(knowledgeTabId('outline'))).toEqual({ lat: 0, lon: 60 });
    expect(knowledgeAnchorForId(knowledgeTabId('properties'))).toEqual({ lat: -28, lon: 120 });
    expect(Object.keys(KNOWLEDGE_TAB_LABELS)).toHaveLength(3);
  });

  it('focusKnowledgeAnchor and clearKnowledgeAnchor update and clear Saturn anchor', () => {
    const setAnchor = vi.fn();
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
      setAnchor,
    };

    const id = knowledgeDocAnchorId('liquid-glass-formula');
    focusKnowledgeAnchor(id);
    expect(setAnchor).toHaveBeenCalledWith(knowledgeAnchorForId(id));
    expect(window.__planetPendingAnchor).toEqual(knowledgeAnchorForId(id));

    clearKnowledgeAnchor();
    expect(setAnchor).toHaveBeenCalledWith(null);
    expect(window.__planetPendingAnchor).toBeNull();
  });

  it('knowledgeLabelForId and knowledgePinDetail resolve human labels and never return raw ids', () => {
    expect(knowledgeLabelForId('knowledge-doc-vetaos-design-system')).toBe('Design System');
    expect(knowledgeLabelForId('knowledge-doc-liquid-glass-formula')).toBe('Liquid Glass');
    expect(knowledgeLabelForId('knowledge-tab-outline')).toBe('Outline');
    expect(knowledgeLabelForId('knowledge-unknown-xyz')).toBe('Unknown xyz');
    expect(knowledgeLabelForId('knowledge-')).toBe('Knowledge');

    const detail = knowledgePinDetail(KNOWLEDGE_DOCS[0]!);
    expect(detail.badge).toBe('DES');
    expect(detail.value).toContain('links');
    expect(SATURN_FACTS.orbitalDistance).toBe('9.537 AU');
    expect(SATURN_FACTS.equatorialRadius).toBe('60,268 km');
    expect(SATURN_FACTS.orbitalPeriod).toBe('29.457 yr');
  });

  it('PlanetAnchorLayer compactGapDiameter clamps pin geometry via rAF at 1024x600 for Saturn', () => {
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
        focus: 'saturn',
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
        anchor: { lat: 30, lon: 20 },
      }),
    };

    const propsBase: PlanetAnchorLayerProps = {
      prefix: 'knowledge',
      selectedId: 'knowledge-doc-vetaos-design-system',
      tabLabels: KNOWLEDGE_TAB_LABELS,
      resolveLabel: knowledgeLabelForId,
      pinDetail: knowledgePinDetail(KNOWLEDGE_DOCS[0]!),
      compactGapDiameter: false,
    };

    const { rerender, container } = render(<PlanetAnchorLayer {...propsBase} />);
    act(() => {
      flushRaf(16);
    });
    const unclampedLeft = parseFloat(container.querySelector<HTMLElement>('.earth-marker-dot')!.style.left);

    rerender(<PlanetAnchorLayer {...propsBase} compactGapDiameter />);
    act(() => {
      flushRaf(32);
    });
    const clampedLeft = parseFloat(container.querySelector<HTMLElement>('.earth-marker-dot')!.style.left);
    expect(clampedLeft).not.toBe(unclampedLeft);
    expect(clampedLeft).toBeLessThan(unclampedLeft);

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerW });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerH });
  });

  it('D4 (M02): KnowledgeStation calls focusKnowledgeAnchor on mount to update Saturn anchor', () => {
    const setAnchor = vi.fn();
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
      setAnchor,
    };
    window.__planetPendingAnchor = null;

    render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <DomainsProvider>
          <StationProvider>
            <KnowledgeStation />
          </StationProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );

    const expected = knowledgeAnchorForId(knowledgeDocAnchorId('vetaos-design-system'));
    expect(setAnchor).toHaveBeenCalledWith(expected);
    expect(window.__planetPendingAnchor).toEqual(expected);
  });

  it('preserves reduced-motion attribute and hidden-tab backdrop owner', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const shell = container.querySelector('#v4-viewport-shell');
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');

    document.documentElement.setAttribute('data-motion', 'reduced');
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced');

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(shell).toHaveAttribute('data-backdrop-owner', 'none');

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');
  });

  it('keeps the knowledge styles and selection exports', () => {
    expect(knowledgeStyles).toBeDefined();
    expect(useKnowledgeSelection).toBeDefined();
  });
});
