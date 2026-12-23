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

  it('shows the three tools, marked as example data, with the open work picked', () => {
    openMap();
    expect(document.querySelectorAll('#harness-dock-list [role="option"]')).toHaveLength(3);
    expect(screen.getByText('Example data')).toBeInTheDocument();
    expect(document.getElementById('inspector-name')).toHaveTextContent('Claude');
    expect(details().getByText('Fix the login page')).toBeInTheDocument();
  });

  it('keeps list, details and timeline on the same run', () => {
    openMap();
    fireEvent.click(document.querySelector('#harness-dock-list [data-harness-id="deepseek"]')!);
    expect(document.getElementById('inspector-name')).toHaveTextContent('DeepSeek');
    fireEvent.click(document.querySelector('#map-timeline [data-action="map.selectRun"][aria-pressed="false"]')!);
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
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toHaveAttribute('data-harness-id', 'deepseek');
    expect(document.activeElement).toHaveAttribute('aria-selected', 'true');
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

  it('keeps ended runs from before the window off the timeline', () => {
    resetMap(Date.now() - 110 * 60_000);
    openMap();
    const bars = [...document.querySelectorAll('#map-timeline [data-action="map.selectRun"]')];
    expect(bars.map((bar) => bar.getAttribute('data-action-arg'))).toEqual(['review', 'plan', 'fix', 'logs', 'check']);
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
    const frame = '#engine-back, #prism-dock button, #engine-statusbar button';
    expect([...document.querySelectorAll(frame)].filter((el) => !el.hasAttribute('data-action'))).toEqual([]);
    expect(pressAction('engine.openTab', 'nope')).toMatchObject({ ok: false });
    expect(listActions()).toEqual(
      expect.arrayContaining(['map.selectTool', 'map.selectRun', 'map.askStop', 'map.stopRun', 'map.openRun', 'look.setGlass']),
    );
    expect(pressAction('map.stopRun', 'fix')).toEqual({ ok: false, reason: 'Needs a confirm first' });
    expect(pressAction('map.nope')).toMatchObject({ ok: false });
  });
});
