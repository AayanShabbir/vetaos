import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';

function openMap() {
  return render(
    <MemoryRouter initialEntries={['/engine/map']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const agent = (id: string) => document.querySelector<HTMLElement>(`[data-harness-id="${id}"]`)!;
const inspector = () => document.getElementById('harness-inspector')!;

const node = (id: string) => document.querySelector<HTMLElement>(`[data-node="${id}"]`)!;
const wire = (id: string) => document.querySelector<SVGGElement>(`[data-wire="${id}"]`)!;

describe('Engine Topology, once the Map', () => {
  it('shows the three places, eight agents on them, and marks example data once', () => {
    openMap();
    const places = [...document.querySelectorAll('[data-place]')].map((el) => el.getAttribute('data-place'));
    expect(places).toEqual(['Mac', 'Rig', 'Cloud']);
    expect(document.querySelectorAll('#harness-dock-list [role="option"]')).toHaveLength(8);
    expect(screen.getAllByText('Example data')).toHaveLength(1);
    expect(screen.queryByText(/San Francisco|Hangzhou|No runs|Stop/)).toBeNull();
    expect(document.querySelector('[data-pin]')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Topology' })).toBeInTheDocument();
  });

  it('says SAMPLE on the graph and UNKNOWN on the links nothing has read', () => {
    openMap();
    const state = (name: string) => screen.getByRole('region', { name }).getAttribute('data-state');
    expect(state('Where it runs and what talks to what')).toBe('sample');
    expect(state('Links of this window')).toBe('unknown');
    const reads = screen.getByRole('region', { name: 'Links of this window' });
    expect(within(reads).getByText('No knowledge read has run in this session.')).toBeInTheDocument();
    expect(within(reads).queryByText('LIVE')).toBeNull();
  });

  it('draws one link for each pair, with its delay band, and a word on the ones in trouble', () => {
    openMap();
    expect(document.querySelectorAll('[data-wire]')).toHaveLength(38);
    expect(wire('claude>gateway')).toHaveAttribute('data-band', 'fast');
    expect(wire('gateway>anthropic-api')).toHaveAttribute('data-band', 'middle');
    expect(wire('hermes>knowledge-api')).toHaveAttribute('data-band', 'slow');
    expect(wire('opencode>model-server')).toHaveAttribute('data-band', 'down');
    const graph = document.getElementById('harness-dock')!;
    expect(within(graph).getByText('◆ slow 212 ms')).toBeInTheDocument();
    expect(within(graph).getByText('× dropped')).toBeInTheDocument();
    // It was down before the screen opened, so nothing broke while someone looked.
    expect(document.querySelector('[data-broke]')).toBeNull();
  });

  it('shows the figures of a service, and does not claim its health', () => {
    openMap();
    fireEvent.click(node('gateway'));
    const panel = screen.getByLabelText('Picked node');
    expect(within(panel).getByText('Runs on Mac')).toBeInTheDocument();
    expect(within(panel).getByText('Unknown: no health check reports here')).toBeInTheDocument();
    expect(within(panel).getByRole('figure', { name: 'Calls in' })).toHaveTextContent('70 /min');
    fireEvent.click(within(panel).getByRole('button', { name: /REST bridge/ }));
    expect(within(screen.getByLabelText('Picked link')).getByText('Gateway → REST bridge')).toBeInTheDocument();
  });

  it('breaks a link once when it is cut, keeps it dashed, and puts it back', () => {
    openMap();
    // The status bar and the shell have a live region of their own.
    const topology = document.getElementById('panel-orbital')!;
    const id = 'gateway>anthropic-api';
    fireEvent.click(wire(id).querySelector('[data-action="map.pickLink"]')!);
    const panel = () => screen.getByLabelText('Picked link');
    expect(within(panel()).getByText('Without this link')).toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Try without this link' }));
    expect(wire(id)).toHaveAttribute('data-band', 'down');
    expect(wire(id)).toHaveAttribute('data-broke');
    expect(within(panel()).getByRole('figure', { name: 'Delay' })).toHaveTextContent('not known');
    expect(within(panel()).getByText('You cut it here, in the example')).toBeInTheDocument();
    expect(within(topology).getByRole('status')).toHaveTextContent('Cut in the example: Gateway to Anthropic API');
    fireEvent.click(within(panel()).getByRole('button', { name: 'Restore this link' }));
    expect(wire(id)).toHaveAttribute('data-band', 'middle');
    expect(wire(id)).not.toHaveAttribute('data-broke');
  });

  it('has a named action for each button and says why one cannot run', () => {
    const { unmount } = openMap();
    const names = [
      'map.cutLink',
      'map.needsYou',
      'map.openFleet',
      'map.openPipelines',
      'map.openWorkspace',
      'map.pick',
      'map.pickLink',
      'map.pickPlace',
      'map.restoreLink',
    ];
    expect(listActions().filter((name) => name.startsWith('map.'))).toEqual(names);
    expect(pressAction('map.pick', 'nobody')).toEqual({ ok: false, reason: 'Nothing on the Topology is called "nobody"' });
    expect(pressAction('map.cutLink', 'opencode>model-server')).toEqual({ ok: false, reason: 'This link is already down' });
    expect(pressAction('map.openFleet', 'gateway')).toMatchObject({ ok: false });
    act(() => {
      pressAction('map.pick', 'codex');
    });
    expect(document.getElementById('inspector-name')).toHaveTextContent('Codex');
    unmount();
    expect(listActions().filter((name) => name.startsWith('map.'))).toEqual([]);
  });

  it('moves between nodes with the arrow keys, and Tab stops only at machines and agents', () => {
    openMap();
    const start = agent('claude');
    start.focus();
    const seen = new Set<Element | null>([start]);
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      start.focus();
      fireEvent.keyDown(start, { key });
      seen.add(document.activeElement);
    }
    expect(seen.size).toBeGreaterThan(2);
    for (const element of seen) expect(element).toHaveAttribute('data-node');
    expect(node('gateway').tabIndex).toBe(-1);
    expect(agent('codex').tabIndex).toBe(0);
  });

  it('opens on the agent that needs you, with its task, state and budget used', () => {
    openMap();
    expect(document.getElementById('inspector-name')).toHaveTextContent('Claude');
    const panel = inspector();
    expect(within(panel).getByText('Engineer: worker core')).toBeInTheDocument();
    expect(within(panel).getByText('Needs you')).toBeInTheDocument();
    expect(within(panel).getByText('148 of 200')).toBeInTheDocument();
    expect(within(panel).getByText('14m 20s of 30m')).toBeInTheDocument();
  });

  it('shows the running task across places and a moving work mark on its line', () => {
    openMap();
    const link = document.querySelector('[data-link="Mac-Rig"]');
    expect(link).not.toBeNull();
    expect(link!.querySelectorAll('path')).toHaveLength(2);
    expect(screen.getByText(/Engineer: worker core on Mac is still running for Verifier: independent check on Rig/)).toBeInTheDocument();
  });

  it('picks another agent and opens Fleet on that agent', () => {
    openMap();
    fireEvent.click(agent('deepseek'));
    expect(document.getElementById('inspector-name')).toHaveTextContent('DeepSeek');
    expect(within(inspector()).getByText('Blocked')).toBeInTheDocument();
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Open Fleet' }));
    expect(document.getElementById('panel-fleet')).toBeInTheDocument();
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('DeepSeek');
  });

  it('opens Pipelines on the picked agent task', () => {
    openMap();
    fireEvent.click(agent('codex'));
    expect(within(inspector()).getByText('Validate 2D SVG fallback label clearances')).toBeInTheDocument();
    fireEvent.click(within(inspector()).getByRole('button', { name: 'Open Pipelines on task' }));
    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
  });

  it('shows the picked place with its agents and hands both tabs a target', () => {
    openMap();
    fireEvent.click(screen.getByRole('button', { name: /^Mac/ }));
    const place = screen.getByLabelText('Picked place');
    expect(within(place).getByText('Agents on Mac')).toBeInTheDocument();
    expect(within(place).getByText('186 of 320')).toBeInTheDocument();
    fireEvent.click(within(place).getByRole('button', { name: 'Open Fleet' }));
    expect(document.getElementById('panel-fleet')).toBeInTheDocument();
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Claude');
  });

  it('says so instead of offering a dead button when an agent or place has no open task', () => {
    openMap();
    fireEvent.click(agent('perplexity'));
    expect(within(inspector()).getByText(/no task to open in Pipelines/)).toBeInTheDocument();
    expect(within(inspector()).queryByRole('button', { name: 'Open Pipelines on task' })).toBeNull();
    expect(within(inspector()).getByRole('button', { name: 'Open Fleet' })).toBeInTheDocument();
    fireEvent.click(agent('claude'));
    fireEvent.click(screen.getByRole('button', { name: /^Cloud/ }));
    const place = screen.getByLabelText('Picked place');
    expect(within(place).getByText(/No open task on Cloud to open in Pipelines/)).toBeInTheDocument();
    expect(within(place).queryByRole('button', { name: 'Open Pipelines on task' })).toBeNull();
  });

  it('adds work, services, traffic and agent detail for each place at 2400px and up', () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === '(width >= 2400px)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      openMap();
      const place = (id: string) => document.querySelector<HTMLElement>(`[data-machine="${id}"]`)!;
      for (const id of ['Mac', 'Rig', 'Cloud']) {
        expect(within(place(id)).getByRole('heading', { name: 'Work on this machine' })).toBeInTheDocument();
        expect(within(place(id)).getByRole('heading', { name: 'Services' })).toBeInTheDocument();
      }
      expect(within(place('Mac')).getByText('Model server · Knowledge API · Gateway')).toBeInTheDocument();
      expect(within(place('Rig')).getByText('Chamber · REST bridge · Broker')).toBeInTheDocument();
      expect(within(place('Cloud')).getByText('No sample tasks on this machine.')).toBeInTheDocument();

      expect(agent('claude')).toHaveTextContent('102/min');
      expect(within(screen.getByRole('table', { name: 'All links' })).getAllByRole('row')).toHaveLength(39);
      const activity = screen.getByRole('list', { name: 'Activity across machines' });
      expect(activity).toHaveTextContent('11:04:12');
      expect(activity).toHaveTextContent('Awaiting Codex independent gate approval');
      const panel = inspector();
      expect(within(panel).getByText('read_file · write_file · edit_file · run_command')).toBeInTheDocument();
      expect(within(panel).getByText('Context').nextSibling).toHaveTextContent('42%');
      expect(within(panel).getByText('Queue').nextSibling).toHaveTextContent('2');

      fireEvent.click(within(place('Mac')).getByRole('button', { name: /Plan: lock goal and scope/ }));
      expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
    } finally {
      window.matchMedia = real;
    }
  });

  it('leaves the wide columns out below 2400px', () => {
    openMap();
    expect(screen.queryByText('Work on this machine')).toBeNull();
    expect(screen.queryByText('Services')).toBeNull();
    expect(agent('claude')).not.toHaveTextContent('/min');
    expect(inspector()).not.toHaveTextContent('Context');
    expect(inspector()).not.toHaveTextContent('Tools');
  });

  it('keeps the workspace read reachable and returns to the places', () => {
    openMap();
    fireEvent.click(screen.getByTestId('earth-open-workspace'));
    expect(screen.getByTestId('engine-workspace-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('workspace-back-to-earth'));
    expect(document.getElementById('harness-dock')).toBeInTheDocument();
    expect(agent('claude')).toHaveAttribute('aria-selected', 'true');
  });
});
