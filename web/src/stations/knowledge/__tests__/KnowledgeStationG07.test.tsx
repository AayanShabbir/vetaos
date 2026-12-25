import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ComponentProps } from 'react';
import { AppRoutes } from '../../../App';
import { StationProvider, useStation } from '../../../shell/useStation';
import { KnowledgeStation } from '../KnowledgeStation';
import { resolveKnowledgeScope } from '../knowledgeScope';

type KnowledgeProps = ComponentProps<typeof KnowledgeStation>;

function tree(props: KnowledgeProps = {}) {
  return (
    <MemoryRouter initialEntries={['/knowledge']}>
      <StationProvider>
        <KnowledgeStation {...props} />
      </StationProvider>
    </MemoryRouter>
  );
}

function renderKnowledge(props: KnowledgeProps = {}) {
  return render(tree(props));
}

const EXAMPLE_TITLES = /Sediment budget notes|Coastal estuary study|22 of 30 nodes/;

describe('G07 Knowledge scope resolver', () => {
  it('distinguishes matched, mismatched and unknown workspaces', () => {
    expect(resolveKnowledgeScope('Veta OS', 'Veta OS')).toBe('match');
    expect(resolveKnowledgeScope('School', 'Veta OS')).toBe('mismatch');
    expect(resolveKnowledgeScope(null, 'Veta OS')).toBe('unknown');
    expect(resolveKnowledgeScope('   ', 'Veta OS')).toBe('unknown');
    expect(resolveKnowledgeScope(undefined, 'Veta OS')).toBe('unknown');
  });
});

describe('G07 Knowledge read-only example slice', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/knowledge');
  });

  it('ignores URL readState and workspace parameters so the shipped route cannot unlock examples', () => {
    const route = '/knowledge?readState=local&workspace=Veta%20OS';
    window.history.replaceState({}, '', route);
    render(
      <MemoryRouter initialEntries={[route]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('knowledge-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(document.body.textContent).not.toMatch(EXAMPLE_TITLES);
    expect(screen.queryByTestId('knowledge-graph-nodes')).toBeNull();
    // The shipped route has its own made-up vault: every panel of it says SAMPLE, the owner's own
    // notes are UNKNOWN, and nothing says LIVE.
    const station = screen.getByTestId('knowledge-station');
    const states = [...station.querySelectorAll('section[data-state]')].map((panel) => [
      panel.querySelector('h2')!.textContent,
      panel.getAttribute('data-state'),
    ]);
    expect(states.length).toBeGreaterThan(3);
    for (const [title, state] of states)
      expect([title, state]).toEqual([title, title === 'Your notes' ? 'unknown' : 'sample']);
    expect(states.map(([title]) => title)).toContain('Your notes');
    expect(station).toHaveTextContent('None of your notes was read.');
  });

  it('ignores a URL workspace string even when the explicit test read state is local', () => {
    window.history.replaceState({}, '', '/knowledge?workspace=Veta%20OS');
    renderKnowledge({ readState: 'local' });
    expect(screen.getByTestId('knowledge-scope-withheld')).toHaveTextContent('Workspace unknown');
    expect(document.body.textContent).not.toMatch(EXAMPLE_TITLES);
  });

  it('keeps the shipped default unavailable and offers the read route only', () => {
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('knowledge-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('knowledge-graph-source')).toHaveTextContent(
      'Savant Olympus · Unavailable · Olympus read port not built · as of —',
    );
    expect(document.body.textContent).not.toMatch(EXAMPLE_TITLES);
    expect(document.body.textContent).not.toMatch(/Example results/);
    fireEvent.click(screen.getByTestId('knowledge-open-connections'));
    expect(screen.getByTestId('settings-tab-connections')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('settings-connection-savant-olympus')).toBeInTheDocument();
  });

  it('renders labelled Example data only when workspace scope matches and never claims live', () => {
    renderKnowledge({ readState: 'local', selectedWorkspace: 'Veta OS' });
    expect(screen.getByTestId('knowledge-source-panel')).toHaveTextContent('Example data');
    expect(screen.getByTestId('knowledge-graph-source')).toHaveTextContent(
      'Savant Olympus · Example data · Not live / Not probed',
    );
    expect(document.body.textContent).not.toMatch(/Live ·|as of 14:02|Connected/);
    expect(screen.getByTestId('knowledge-graph-nodes')).toHaveTextContent('22 of 30 nodes');
    fireEvent.click(screen.getByTestId('knowledge-recheck-olympus'));
    expect(screen.getByTestId('knowledge-recheck-note')).toHaveTextContent(
      'No read transport exists in this build. State is unchanged.',
    );
  });

  it('labels search results Example results and never accepts them as live', () => {
    renderKnowledge({ readState: 'local', selectedWorkspace: 'Veta OS' });
    fireEvent.click(screen.getByTestId('knowledge-tab-search'));
    expect(screen.getByTestId('knowledge-search-panel')).toHaveTextContent('Example results');
    expect(screen.getByTestId('knowledge-search-provenance')).toHaveTextContent(
      'Example results are fixture content for layout only. Never accepted as live.',
    );
    const input = screen.getByTestId('knowledge-search-input');
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(screen.getByTestId('knowledge-search-empty')).toHaveTextContent(
      'No example results match this query.',
    );
    fireEvent.change(input, { target: { value: 'estuary' } });
    const results = screen.getAllByRole('button', { name: /Estuary/i });
    expect(results.length).toBeGreaterThan(0);
    results[0]!.focus();
    fireEvent.keyDown(results[0]!, { key: 'Enter' });
    expect(screen.getByTestId('knowledge-reader')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('knowledge-reader')).toBeNull();
    expect(screen.getByTestId('knowledge-search-panel')).toBeInTheDocument();
  });

  it('supports roving arrow keys, Enter to open the reader and Escape to return focus', () => {
    renderKnowledge({ readState: 'local', selectedWorkspace: 'Veta OS' });
    const nodes = screen.getByTestId('knowledge-graph-nodes');
    const buttons = nodes.querySelectorAll<HTMLButtonElement>('button');
    expect(buttons).toHaveLength(22);
    expect(buttons[0]).toHaveAttribute('tabindex', '0');
    buttons[0]!.focus();
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowDown' });
    expect(buttons[1]).toHaveFocus();
    expect(buttons[1]).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(buttons[1]!, { key: 'Enter' });
    expect(screen.getByTestId('knowledge-reader')).toHaveTextContent('Example data');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('knowledge-reader')).toBeNull();
    expect(buttons[1]).toHaveFocus();
  });

  it('navigates tabs with Left, Right, Home and End keys', () => {
    renderKnowledge({ readState: 'local', selectedWorkspace: 'Veta OS' });
    const graphTab = screen.getByTestId('knowledge-tab-graph');
    graphTab.focus();
    fireEvent.keyDown(graphTab, { key: 'ArrowLeft' });
    expect(screen.getByTestId('knowledge-tab-search')).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId('knowledge-tab-search'), { key: 'End' });
    expect(screen.getByTestId('knowledge-tab-properties')).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId('knowledge-tab-properties'), { key: 'Home' });
    expect(screen.getByTestId('knowledge-tab-search')).toHaveFocus();
  });

  it('withholds every row when the selected workspace differs from the source workspace', () => {
    function SettingsProbe() {
      const { activeSubTabs } = useStation();
      return <output data-testid="knowledge-settings-probe">{activeSubTabs.settings}</output>;
    }
    render(
      <MemoryRouter initialEntries={['/knowledge']}>
        <StationProvider>
          <KnowledgeStation readState="local" selectedWorkspace="School" />
          <SettingsProbe />
        </StationProvider>
      </MemoryRouter>,
    );
    const withheld = screen.getByTestId('knowledge-scope-withheld');
    expect(withheld).toHaveTextContent('Workspace mismatch');
    expect(withheld).toHaveTextContent('Wrong workspace');
    expect(withheld).toHaveTextContent('Results withheld');
    expect(withheld).toHaveTextContent('Rows shown: none · Counts shown: none.');
    expect(screen.getByTestId('knowledge-source-panel')).toHaveTextContent(/Last sync\s*UNKNOWN/);
    expect(document.body.textContent).not.toMatch(EXAMPLE_TITLES);
    expect(document.body.textContent).not.toMatch(/22 of 30|Example results/);
    expect(screen.getByTestId('knowledge-change-scope-caption')).toHaveTextContent(
      'read-only source list with no workspace scope control',
    );
    expect(screen.getByTestId('knowledge-change-scope-caption')).not.toHaveTextContent(
      'Workspace scope in Settings',
    );
    fireEvent.click(screen.getByTestId('knowledge-change-scope'));
    expect(screen.getByTestId('knowledge-settings-probe')).toHaveTextContent('connections');
  });

  it('withholds every row when the selected workspace is unknown', () => {
    renderKnowledge({ readState: 'local' });
    const withheld = screen.getByTestId('knowledge-scope-withheld');
    expect(withheld).toHaveTextContent('Workspace unknown');
    expect(withheld).toHaveTextContent('Results withheld');
    expect(document.body.textContent).not.toMatch(EXAMPLE_TITLES);
    expect(screen.getByTestId('knowledge-source-panel')).toHaveTextContent(/Last sync\s*UNKNOWN/);
  });

  it('shows no cached rows, counts or retained reader after denial', () => {
    const { rerender } = renderKnowledge({ readState: 'local', selectedWorkspace: 'Veta OS' });
    fireEvent.click(screen.getByTestId('knowledge-tab-outline'));
    const sections = screen.getByTestId('knowledge-outline-sections').querySelectorAll('button');
    fireEvent.click(sections[0]!);
    expect(screen.getByTestId('knowledge-reader')).toBeInTheDocument();
    expect(document.body.textContent).toMatch(/Sediment budget notes/);

    rerender(tree({ readState: 'denied' }));
    expect(screen.getByTestId('knowledge-outline-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('knowledge-outline-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('knowledge-denied-cleared')).toHaveTextContent(
      'No rows or cached fragments are shown.',
    );
    expect(screen.queryByTestId('knowledge-reader')).toBeNull();
    expect(document.body.textContent).not.toMatch(EXAMPLE_TITLES);
    expect(document.body.textContent).not.toMatch(/22 of 30|Example results/);
  });
});
