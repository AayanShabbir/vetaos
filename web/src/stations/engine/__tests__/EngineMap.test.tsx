import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import { exampleState, getMap, resetMap, toolWord } from '../map/mapStore';

function openMap() {
  return render(
    <MemoryRouter initialEntries={['/engine/map']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const details = () => within(document.getElementById('harness-inspector')!);

describe('Engine Map', () => {
  beforeEach(() => resetMap());

  it('shows all eight harnesses, marked once as example data, with the open work picked', () => {
    openMap();
    expect(document.querySelectorAll('#harness-dock-list [role="option"]')).toHaveLength(8);
    expect(screen.getByText('Example data')).toBeInTheDocument();
    expect(document.getElementById('inspector-name')).toHaveTextContent('Claude');
    expect(details().getByText('Fix the login page')).toBeInTheDocument();
  });

  it('keeps harness list, run lists and details on the same run', () => {
    openMap();
    fireEvent.click(document.querySelector('#harness-dock-list [data-harness-id="deepseek"]')!);
    expect(document.getElementById('inspector-name')).toHaveTextContent('DeepSeek');
    fireEvent.click(document.querySelector('#harness-dock [data-action="map.selectRun"][data-action-arg="tidy"]')!);
    expect(details().getByText('Tidy the build scripts')).toBeInTheDocument();
    expect(document.querySelector('#harness-dock-list [aria-selected="true"]')).toHaveAttribute(
      'data-harness-id',
      'claude',
    );
  });

  it('moves through the tools with the arrow keys', () => {
    openMap();
    const first = document.querySelector<HTMLElement>('#harness-dock-list [data-harness-id="claude"]')!;
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveAttribute('data-harness-id', 'codex');
    expect(document.activeElement).toHaveAttribute('aria-selected', 'true');
    // A harness without runs takes the focus but cannot be picked, and says why.
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toHaveAttribute('data-harness-id', 'hermes');
    expect(document.activeElement).toHaveAttribute('aria-selected', 'false');
    expect(document.activeElement).toHaveAttribute('aria-disabled', 'true');
    expect(within(document.activeElement as HTMLElement).getByTitle('That tool has not joined yet')).toHaveTextContent('No runs');
  });

  it('jumps to the run that needs you, and says why Review cannot open yet', () => {
    openMap();
    fireEvent.click(screen.getByRole('button', { name: /Needs you\s*1/ }));
    expect(details().getByText('Check the login fix')).toBeInTheDocument();
    fireEvent.click(details().getByRole('button', { name: 'Review' }));
    expect(document.getElementById('panel-approval')).not.toBeInTheDocument();
    expect(details().getByText('The run screen is not built yet')).toBeInTheDocument();
  });

  it('keeps a pick made in Fleet when you only pass through the Map', () => {
    openMap();
    const go = (tab: string) => fireEvent.click(document.getElementById(`tab-btn-${tab}`)!);
    const inFleet = () => {
      go('fleet');
      fireEvent.click(screen.getByTestId('fleet-view-baseline'));
      return document.getElementById('fleet-insp-name');
    };
    fireEvent.click(document.querySelector('#harness-dock-list [data-harness-id="claude"]')!);
    expect(inFleet()).toHaveTextContent('Claude');
    fireEvent.click(document.querySelector('#panel-fleet [data-harness="codex"]')!);
    go('orbital');
    expect(inFleet()).toHaveTextContent('Codex');
    go('orbital');
    fireEvent.click(document.querySelector('#harness-dock-list [data-harness-id="claude"]')!);
    expect(inFleet()).toHaveTextContent('Claude');
  });

  it('backs out of the stop question with Escape, without leaving the Map', () => {
    openMap();
    fireEvent.click(details().getByRole('button', { name: 'Stop' }));
    details().getByRole('button', { name: 'Stop all 3' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
    expect(getMap().confirmStop).toBeNull();
    expect(document.activeElement).toBe(details().getByRole('button', { name: 'Stop' }));
  });

  it('drops the stop question when you leave the Map', () => {
    const view = openMap();
    fireEvent.click(details().getByRole('button', { name: 'Stop' }));
    view.unmount();
    expect(getMap().confirmStop).toBeNull();
  });

  it('lists every run once, the waiting ones under Needs you', () => {
    openMap();
    const args = [...document.querySelectorAll('#harness-dock [data-action="map.selectRun"]')].map((row) =>
      row.getAttribute('data-action-arg'),
    );
    expect(args).toEqual(['check', 'logs', 'fix', 'plan', 'review', 'compare', 'tidy']);
  });

  it('opens the details on a pick, and Close or Escape puts them away without leaving the Map', () => {
    openMap();
    const column = () => document.getElementById('harness-inspector')!.parentElement!;
    const pick = () => fireEvent.click(document.querySelector('#harness-dock-list [data-harness-id="codex"]')!);
    expect(column()).not.toHaveAttribute('data-open');
    pick();
    expect(column()).toHaveAttribute('data-open');
    fireEvent.click(details().getByRole('button', { name: 'Close' }));
    expect(column()).not.toHaveAttribute('data-open');
    pick();
    fireEvent.keyDown(document.activeElement!.closest('#harness-dock')!, { key: 'Escape' });
    expect(column()).not.toHaveAttribute('data-open');
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
  });

  it('says Failed, not Idle, when the last run of a tool failed', () => {
    const map = exampleState(Date.now());
    expect(toolWord({ ...map, runs: map.runs.filter((run) => run.id !== 'check') }, 'codex')).toBe('Failed');
  });

  it('asks before it stops a run and the work it handed over', () => {
    openMap();
    fireEvent.click(details().getByRole('button', { name: 'Stop' }));
    expect(details().getByText('Stop this and 2 it handed over?')).toBeInTheDocument();
    expect(getMap().runs.some((run) => run.state === 'stopped')).toBe(false);
    details().getByRole('button', { name: 'Stop all 3' }).focus();
    fireEvent.click(details().getByRole('button', { name: 'Stop all 3' }));
    expect(document.activeElement).toHaveTextContent('Fix the login page');
    expect(screen.getByText('Stopped Fix the login page and 2 more')).toHaveAttribute('role', 'status');
    expect(getMap().runs.filter((run) => run.state === 'stopped').map((run) => run.id)).toEqual(['fix', 'logs', 'check']);
    expect(details().getByRole('button', { name: 'Stop' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Nothing needs you')).toBeInTheDocument();
  });

  it('makes every Map button a named action that works without the mouse', () => {
    openMap();
    const unnamed = [...document.querySelectorAll('#panel-orbital button')].filter((el) => !el.hasAttribute('data-action'));
    expect(unnamed).toEqual([]);
    const frame = '#engine-back, #prism-dock-wrap button';
    expect([...document.querySelectorAll(frame)].filter((el) => !el.hasAttribute('data-action'))).toEqual([]);
    expect(pressAction('engine.openTab', 'nope')).toMatchObject({ ok: false });
    expect(listActions()).toEqual(
      expect.arrayContaining(['map.selectTool', 'map.selectRun', 'map.askStop', 'map.stopRun', 'map.openRun', 'look.setGlass']),
    );
    expect(pressAction('map.stopRun', 'fix')).toEqual({ ok: false, reason: 'Needs a confirm first' });
    expect(pressAction('map.nope')).toMatchObject({ ok: false });
  });
});
