import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { KNOWLEDGE_DOCS } from '../../../data/knowledge';
import { knowledgeStyles } from '../index';
import {
  KNOWLEDGE_TAB_LABELS,
  WORLD,
  knowledgeAnchorForId,
  knowledgeDocAnchorId,
  knowledgeLabelForId,
  knowledgeTabId,
  noteIdOf,
} from '../knowledgeAnchor';
import {
  clearKnowledgeAnchor,
  clearTrail,
  focusKnowledgeAnchor,
  selectKnowledge,
  useKnowledgeFocus,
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

  it('reaches Knowledge from the shell and Back restores focus', () => {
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

  it('Escape leaves the station while only the start note is open', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-knowledge'));
    expect(screen.getByTestId('knowledge-reader')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('life');
  });
});

describe('Knowledge anchor helpers', () => {
  afterEach(() => {
    act(() => {
      clearTrail();
      clearKnowledgeAnchor();
    });
  });

  it('gives an id the same place on the map each time, inside the map', () => {
    for (const { id } of KNOWLEDGE_DOCS) {
      const place = knowledgeAnchorForId(knowledgeDocAnchorId(id));
      expect(place).toEqual(knowledgeAnchorForId(knowledgeDocAnchorId(id)));
      expect(place.x).toBeGreaterThanOrEqual(0);
      expect(place.x).toBeLessThanOrEqual(WORLD.width);
      expect(place.y).toBeGreaterThanOrEqual(0);
      expect(place.y).toBeLessThanOrEqual(WORLD.height);
    }
    expect(
      new Set(KNOWLEDGE_DOCS.map(({ id }) => JSON.stringify(knowledgeAnchorForId(id)))).size,
    ).toBe(KNOWLEDGE_DOCS.length);
    expect(knowledgeTabId('outline')).toBe('knowledge-tab-outline');
    expect(Object.keys(KNOWLEDGE_TAB_LABELS)).toHaveLength(3);
  });

  it('focus and clear set and drop the note the map keeps in view', () => {
    const { result } = renderHook(() => useKnowledgeFocus());
    act(() => focusKnowledgeAnchor(knowledgeDocAnchorId('liquid-glass-formula')));
    expect(result.current).toBe('liquid-glass-formula');
    act(() => clearKnowledgeAnchor());
    expect(result.current).toBeNull();
  });

  it('a selection takes a note id or its anchor id, and null forgets it', () => {
    const { result } = renderHook(() => useKnowledgeSelection());
    act(() => selectKnowledge(knowledgeDocAnchorId('a')));
    expect(result.current.selectedId).toBe('a');
    act(() => selectKnowledge('b'));
    expect(result.current.selectedId).toBe('b');
    act(() => selectKnowledge(null));
    expect(result.current.selectedId).toBeNull();
    expect(noteIdOf('b')).toBe('b');
  });

  it('knowledgeLabelForId resolves human labels and never returns raw ids', () => {
    expect(knowledgeLabelForId('knowledge-tab-outline')).toBe('Outline');
    expect(knowledgeLabelForId('knowledge-unknown-xyz')).toBe('Unknown xyz');
    expect(knowledgeLabelForId('knowledge-')).toBe('Knowledge');
    expect(knowledgeLabelForId('knowledge-doc-vetaos-design-system')).toBe(
      'Doc vetaos design system',
    );
    expect(KNOWLEDGE_DOCS.find((d) => d.id === 'vetaos-design-system')?.shortTitle).toBe(
      'Design System',
    );
    expect(knowledgeLabelForId('knowledge-doc-liquid-glass-formula')).toBe(
      'Doc liquid glass formula',
    );
    expect(KNOWLEDGE_DOCS.find((d) => d.id === 'liquid-glass-formula')?.shortTitle).toBe(
      'Liquid Glass',
    );
  });

  it('KNOWLEDGE_DOCS[0] keeps its type label and its links', () => {
    const doc = KNOWLEDGE_DOCS[0]!;
    expect(doc.typeLabel).toBe('Design systems');
    expect(doc.links).toHaveLength(5);
  });

  it('shows no private store name, socket or count that reads like a real machine', () => {
    expect(JSON.stringify(KNOWLEDGE_DOCS)).not.toMatch(/Vault\b|\/run\/|\/home\/|\b\d,\d{3}\b/);
  });

  it('preserves reduced-motion attribute and never shows a backdrop', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    document.documentElement.setAttribute('data-motion', 'reduced');
    for (const hidden of [true, false]) {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      // The Atlas draws inside its own panel. The ground around the station has nothing to draw on.
      const drawn = [...container.querySelectorAll('canvas')].filter((canvas) => !canvas.closest('#panel-knowledge'));
      expect(drawn).toEqual([]);
    }
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced');
    document.documentElement.removeAttribute('data-motion');
  });

  it('keeps the knowledge styles and selection exports', () => {
    expect(knowledgeStyles).toBeDefined();
    expect(useKnowledgeSelection).toBeDefined();
  });
});
