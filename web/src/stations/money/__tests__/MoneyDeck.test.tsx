import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { StationProvider } from '../../../shell/useStation';
import { MoneyStation } from '../MoneyStation';

type State = 'denied' | 'empty' | 'unavailable' | 'local';

const PANELS = {
  stocks: ['Equity', 'Positions', 'What moved today', 'Budget by category', 'Subscriptions'],
  budget: ['This month', 'Budget by category', 'Subscriptions'],
  paper: ['Positions', 'What moved today', 'Account', 'Ledger'],
} as const;

function show(readState: State, pane: keyof typeof PANELS = 'stocks') {
  const view = render(
    <MemoryRouter initialEntries={['/money']}>
      <StationProvider>
        <MoneyStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
  if (pane !== 'stocks') fireEvent.click(screen.getByTestId(`menubar-word-${pane}`));
  return view;
}

const panel = (name: string) => screen.getByRole('region', { name });

describe('Money deck', () => {
  beforeEach(() => localStorage.clear());

  it.each(['stocks', 'budget', 'paper'] as const)('%s: every panel says SAMPLE, and one is the hero', (pane) => {
    show('unavailable', pane);
    for (const name of PANELS[pane]) {
      expect(panel(name)).toHaveAttribute('data-state', 'sample');
      expect(panel(name)).toHaveTextContent('SAMPLE');
    }
    expect(document.querySelectorAll('[data-hero]')).toHaveLength(1);
    expect(screen.getByTestId('money-station')).not.toHaveTextContent('LIVE');
  });

  it.each([
    ['denied', 'stocks'],
    ['denied', 'budget'],
    ['denied', 'paper'],
    ['empty', 'stocks'],
    ['empty', 'budget'],
    ['empty', 'paper'],
  ] as const)('%s, %s: every panel is UNKNOWN with a reason and shows no number', (state, pane) => {
    show(state, pane);
    const reason = state === 'denied' ? 'the read was denied' : 'nothing came back';
    for (const name of PANELS[pane]) {
      expect(panel(name)).toHaveAttribute('data-state', 'unknown');
      expect(panel(name)).toHaveTextContent(reason);
      expect(panel(name).textContent, name).not.toMatch(/\d/);
    }
  });

  it('says where the month ends at this pace', () => {
    show('unavailable', 'budget');
    const hero = panel('This month');
    expect(hero).toHaveTextContent('At this pace the month ends at');
    expect(hero).toHaveTextContent('1,621');
    expect(hero).toHaveTextContent('79 under the limit');
  });

  it('gives each pace verdict a word, not only a colour', () => {
    show('unavailable', 'budget');
    const table = within(panel('Budget by category')).getByRole('table');
    expect(table).toHaveTextContent('130 of 150, 25 ahead of pace');
    expect(table).toHaveTextContent('140 of 200, on pace');
    expect(table).toHaveTextContent('600 of 600, paid, once a month');
  });

  it('chooses a position by click or by name, and shows it in the list of moves', () => {
    show('unavailable');
    const map = panel('Positions');
    const energy = within(map).getByRole('button', { name: /Sample energy/ });
    fireEvent.click(energy);
    expect(energy).toHaveAttribute('aria-pressed', 'true');
    expect(within(map).getByRole('status')).toHaveTextContent('ENERGY');
    expect(panel('What moved today').querySelector('[data-on]')).toHaveTextContent('ENERGY');
    act(() => {
      expect(pressAction('money.point', 'energy')).toEqual({ ok: true });
    });
    expect(energy).toHaveAttribute('aria-pressed', 'false');
    expect(pressAction('money.point', 'nothing')).toEqual({ ok: false, reason: 'no position "nothing"' });
  });

  it('moves between tiles with the arrow keys', () => {
    show('unavailable');
    const tiles = within(panel('Positions')).getAllByRole('button');
    expect(tiles.map((tile) => tile.tabIndex)).toEqual([0, ...tiles.slice(1).map(() => -1)]);
    tiles[0]!.focus();
    fireEvent.keyDown(tiles[0]!, { key: 'ArrowRight' });
    expect(tiles[1]).toHaveFocus();
    fireEvent.keyDown(tiles[1]!, { key: 'End' });
    expect(tiles[tiles.length - 1]).toHaveFocus();
  });

  it('changes how many sessions are in view, and reads them with the arrow keys', () => {
    show('unavailable');
    const hero = panel('Equity');
    const field = within(hero).getByRole('slider');
    expect(field).toHaveAttribute('aria-valuemax', '119');
    fireEvent.click(within(hero).getByRole('button', { name: '30' }));
    expect(field).toHaveAttribute('aria-valuemax', '29');
    act(() => field.focus());
    fireEvent.keyDown(field, { key: 'ArrowLeft' });
    expect(field).toHaveAttribute('aria-valuetext', expect.stringMatching(/^1 session ago · [\d,]+ USD/));
  });

  it('names its actions while it is on the screen, and none of them trades', () => {
    const view = show('unavailable');
    const names = listActions().filter((name) => name.startsWith('money.'));
    expect(names).toEqual(['money.openConnections', 'money.point', 'money.range', 'money.recheck']);
    view.unmount();
    expect(listActions().filter((name) => name.startsWith('money.'))).toEqual([]);
  });
});
