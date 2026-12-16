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
});
