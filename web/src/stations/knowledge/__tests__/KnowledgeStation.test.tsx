import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { StationProvider } from '../../../shell/useStation';
import { KnowledgeStation } from '../KnowledgeStation';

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
      .filter((val) => val !== '0' && val !== '50%');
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
  });
});
