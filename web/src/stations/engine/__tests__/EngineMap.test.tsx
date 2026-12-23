import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import { getMap, resetMap } from '../map/mapStore';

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

  it('jumps to the run that needs you, then offers Review', () => {
    openMap();
    fireEvent.click(screen.getByRole('button', { name: /Needs you\s*1/ }));
    expect(details().getByText('Check the login fix')).toBeInTheDocument();
    fireEvent.click(details().getByRole('button', { name: 'Review' }));
    expect(document.getElementById('panel-approval')).toBeInTheDocument();
  });

  it('asks before it stops a run and the work it handed over', () => {
    openMap();
    fireEvent.click(details().getByRole('button', { name: 'Stop' }));
    expect(details().getByText('Stop this and 2 it handed over?')).toBeInTheDocument();
    expect(getMap().runs.some((run) => run.state === 'stopped')).toBe(false);
    fireEvent.click(details().getByRole('button', { name: 'Stop all 3' }));
    expect(getMap().runs.filter((run) => run.state === 'stopped').map((run) => run.id)).toEqual(['fix', 'logs', 'check']);
    expect(details().getByRole('button', { name: 'Stop' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Nothing needs you')).toBeInTheDocument();
  });

  it('makes every Map button a named action that works without the mouse', () => {
    openMap();
    const unnamed = [...document.querySelectorAll('#panel-orbital button')].filter((el) => !el.hasAttribute('data-action'));
    expect(unnamed).toEqual([]);
    expect(listActions()).toEqual(
      expect.arrayContaining(['map.selectTool', 'map.selectRun', 'map.askStop', 'map.stopRun', 'map.openRun', 'look.setGlass']),
    );
    expect(pressAction('map.stopRun', 'fix')).toEqual({ ok: false, reason: 'Needs a confirm first' });
    expect(pressAction('map.nope')).toMatchObject({ ok: false });
  });
});
