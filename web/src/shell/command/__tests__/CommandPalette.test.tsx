import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { registerActions } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';

const input = () => screen.getByRole<HTMLInputElement>('combobox');
const palette = () => document.getElementById('command-palette')!;
const say = () => document.getElementById('command-palette-say')!;
const press = (key: string, init = {}) => fireEvent.keyDown(input(), { key, ...init });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const domain = () => document.documentElement.dataset.domain;

async function start(path = '/life', key = ':') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  fireEvent.keyDown(window, key === 'k' ? { key, ctrlKey: true } : { key });
  await act(async () => {});
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-motion');
});
afterEach(() => {
  delete window.vetaosDesktop;
});

describe('the command line', () => {
  it('says what Enter does, then does it', async () => {
    await start();
    expect(say()).toHaveTextContent('Type a command');
    type('go fleet');
    expect(say()).toHaveTextContent('Goes to Engine · Fleet.');
    press('Enter');
    expect(palette()).not.toHaveAttribute('open');
    expect(document.getElementById('panel-fleet')).toBeInTheDocument();
  });

  it('goes to a section of a station', async () => {
    await start();
    type('go settings appearance');
    press('Enter');
    expect(screen.getByTestId('settings-tab-appearance')).toHaveAttribute('aria-selected', 'true');
  });

  it('stays and says why when it cannot', async () => {
    await start();
    type('mute');
    press('Enter');
    expect(palette()).toHaveAttribute('open');
    expect(say()).toHaveTextContent('Nothing here makes a sound yet');
    type('constructor');
    press('Enter');
    expect(say()).toHaveTextContent('“constructor” is not a command.');
  });

  it('fills in with Tab, goes round, and goes back with Shift', async () => {
    await start();
    type('mo');
    press('Tab');
    expect(input()).toHaveValue('motion ');
    press('Tab');
    expect(input()).toHaveValue('motion full');
    press('Tab');
    expect(input()).toHaveValue('motion calm');
    press('Tab', { shiftKey: true });
    expect(input()).toHaveValue('motion full');
    type('runs failed | open');
    expect(press('Tab')).toBe(true);
  });

  it('brings back earlier lines with the arrows and keeps what was being typed', async () => {
    await start();
    type('motion still');
    press('Enter');
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-motion', 'reduced'));
    expect(document.getElementById('command-notice')).toHaveTextContent('Motion is still now.');
    fireEvent.keyDown(window, { key: ':' });
    type('go life');
    press('Enter');
    fireEvent.keyDown(window, { key: ':' });
    type('ne');
    press('ArrowUp');
    expect(input()).toHaveValue('go life');
    press('ArrowUp');
    press('ArrowUp');
    expect(input()).toHaveValue('motion still');
    press('ArrowDown');
    press('ArrowDown');
    expect(input()).toHaveValue('ne');
  });

  it('goes into a list with Enter and opens the chosen run', async () => {
    await start('/engine/plan');
    type('runs waiting');
    const list = await screen.findByRole('group', { name: 'Runs waiting to start' });
    expect(list).toHaveTextContent('SAMPLE');
    expect(within(list).getAllByRole('option')).toHaveLength(1);
    press('Enter');
    expect(within(list).getByRole('option')).toHaveAttribute('aria-selected', 'true');
    expect(say()).toHaveTextContent('Opens the request that holds the run run-review');
    press('Enter');
    await waitFor(() => expect(screen.getByTestId('request-row-example-2')).toHaveFocus());
    expect(palette()).not.toHaveAttribute('open');
    expect(await screen.findByTestId('request-detail')).toHaveTextContent('run-review');
  });

  it('opens the first run of a piped list, and a task on Pipelines', async () => {
    await start('/life');
    await screen.findByText(/Type a command/);
    type('runs running | open');
    await waitFor(() => expect(say()).toHaveTextContent('First of 1 running run'));
    press('Enter');
    await waitFor(() => expect(screen.getByTestId('request-row-example-2')).toHaveFocus());
    fireEvent.keyDown(document.body, { key: ':' });
    type('open demo-t08');
    press('Enter');
    await waitFor(() => expect(document.getElementById('panel-pipelines')).toBeInTheDocument());
  });

  it('shows the keys for help', async () => {
    await start();
    type('help');
    press('Enter');
    expect(await screen.findByTestId('key-sheet')).toHaveTextContent('runs [failed|running|waiting] [tool]');
  });

  it('goes back to the search with Backspace on an empty line', async () => {
    await start();
    press('Backspace');
    expect(palette()).toHaveAttribute('data-mode', 'search');
  });
});

describe('named actions', () => {
  const stop = vi.fn();
  let blocked: string | null = null;
  let remove = () => {};
  beforeEach(() => {
    stop.mockClear();
    blocked = null;
    remove = registerActions([{ name: 'test.stop', label: () => 'Stop it', blocked: () => blocked, run: stop }]);
  });
  afterEach(() => remove());

  it('needs a second Enter, which a held key, another line or Escape does not give', async () => {
    await start();
    type('test.stop run-7');
    press('Enter');
    expect(stop).not.toHaveBeenCalled();
    expect(say()).toHaveTextContent('Press Enter again');
    press('Enter', { repeat: true });
    expect(stop).not.toHaveBeenCalled();
    type('test.stop run-8');
    press('Enter');
    expect(stop).not.toHaveBeenCalled();
    press('Escape');
    expect(palette()).toHaveAttribute('open');
    expect(say()).not.toHaveTextContent('Press Enter again');
    press('Enter');
    expect(stop).not.toHaveBeenCalled();
    press('Enter');
    await waitFor(() => expect(palette()).not.toHaveAttribute('open'));
    expect(stop).toHaveBeenCalledExactlyOnceWith('run-8');
  });

  it('asks the same from the search, for keys and for clicks', async () => {
    await start('/life', 'k');
    type('test.stop');
    const row = screen.getByRole('option', { selected: true });
    fireEvent.click(row);
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(row);
    await waitFor(() => expect(stop).toHaveBeenCalledOnce());
  });

  it('does not take a double click for the second yes', async () => {
    await start('/life', 'k');
    type('test.stop');
    const row = screen.getByRole('option', { selected: true });
    fireEvent.click(row, { detail: 1 });
    fireEvent.click(row, { detail: 2 });
    await act(async () => {});
    expect(stop).not.toHaveBeenCalled();
    expect(say()).toHaveTextContent('Press Enter again');
  });

  it('says so when an action breaks, and can be used again', async () => {
    stop.mockImplementationOnce(() => {
      throw new Error('No link');
    });
    await start();
    type('test.stop');
    press('Enter');
    press('Enter');
    await waitFor(() => expect(say()).toHaveTextContent('It broke off with an error. No link'));
    press('Enter');
    press('Enter');
    await waitFor(() => expect(stop).toHaveBeenCalledTimes(2));
  });

  it('refuses a word the action does not know, instead of doing nothing', async () => {
    await start('/engine/plan');
    type('page.reread nonsense');
    expect(say()).toHaveTextContent(/There is no “nonsense” here\. Say which one: .*ledger/);
    type('theme.toggle now');
    expect(say()).toHaveTextContent('“theme.toggle” takes nothing after it.');
    type('shell.sidebar now');
    expect(say()).toHaveTextContent('“shell.sidebar” takes nothing after it.');
  });

  it('gives the reason of the action’s own check, also after the second Enter', async () => {
    blocked = 'Nothing is running';
    await start();
    type('test.stop');
    press('Enter');
    press('Enter');
    await waitFor(() => expect(say()).toHaveTextContent('Nothing is running'));
    expect(stop).not.toHaveBeenCalled();
    expect(palette()).toHaveAttribute('open');
  });

  it('reads the words and the state of the button, and does not press one that is off', async () => {
    const button = document.createElement('button');
    button.dataset.action = 'test.stop';
    button.textContent = 'Stop the clock';
    document.body.appendChild(button);
    await start();
    type('test.stop');
    expect(say()).toHaveTextContent('Stop the clock.');
    press('Enter');
    button.disabled = true;
    press('Enter');
    await waitFor(() => expect(say()).toHaveTextContent('Its button is off now.'));
    expect(stop).not.toHaveBeenCalled();
    button.remove();
  });

  it('asks which one when every button of the action names one', async () => {
    await start('/engine/plan');
    type('page.reread');
    expect(say()).toHaveTextContent(/Say which one: .*ledger/);
    type('page.reread ledger');
    expect(say()).toHaveTextContent('Read Engine ledger again.');
  });
});

describe('the search', () => {
  it('finds a screen, shows its key and goes there', async () => {
    await start('/life', 'k');
    type('pipe');
    const first = screen.getByRole('option', { selected: true });
    expect(first).toHaveTextContent('Engine · Pipelines3');
    press('Enter');
    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();
  });

  it('turns into the command line when the text starts with a colon', async () => {
    await start('/life', 'k');
    type(':go map');
    expect(palette()).toHaveAttribute('data-mode', 'command');
    expect(input()).toHaveValue('go map');
    expect(input()).toHaveFocus();
  });

  it('marks one row only, even when one request is in two groups', async () => {
    await start('/life', 'k');
    await waitFor(() => expect(within(palette()).getByRole('group', { name: 'Needs you' })).toBeInTheDocument());
    const rows = within(palette()).getAllByRole('option');
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    expect(within(palette()).getAllByRole('option', { selected: true })).toHaveLength(1);
  });

  it('has no glass entries and says when nothing fits', async () => {
    await start('/life', 'k');
    type('glass');
    expect(within(palette()).queryAllByRole('option')).toHaveLength(0);
    expect(say()).toHaveTextContent('Nothing fits “glass”.');
    expect(domain()).toBe('life');
  });

  it('changes the theme for every part of the shell', async () => {
    await start('/life', 'k');
    type('light');
    press('Enter');
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-theme', 'light'));
    fireEvent.keyDown(window, { key: ':' });
    type('motion still');
    press('Enter');
    await act(async () => {});
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });
});

describe('in the desktop app', () => {
  it('shows no samples and says that the lists are not known', async () => {
    const refused = async () => ({ state: 'unavailable' });
    window.vetaosDesktop = {
      listWorkspaces: refused,
      dispatch: new Proxy({}, { get: () => refused }) as never,
    };
    await start();
    type('runs');
    await waitFor(() => expect(say()).toHaveTextContent('Not known: The Engine is not available.'));
    expect(palette()).toHaveTextContent('UNKNOWN');
    expect(palette()).not.toHaveTextContent('run-lead');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'n' });
    await waitFor(() => expect(document.getElementById('command-notice')).toHaveTextContent('Not known if anything needs you'));
    expect(domain()).toBe('life');
  });
});
