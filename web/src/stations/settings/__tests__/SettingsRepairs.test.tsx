import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import { STATIONS } from '../../../data/shell';
import { measure } from '../../../lab/sound/measure';
import { SOUND_NAMES } from '../../../sound';
import * as desk from '../../../sound/sound';
import { StationProvider } from '../../../shell/useStation';
import { GROUNDS, INKS } from '../contrast';
import { answerFor, buildKeyMap } from '../keyMap';
import { SettingsStation } from '../SettingsStation';
import { ABOUT, readStorageMap } from '../storageMap';

vi.mock('../../../lab/sound/measure', () => ({ measure: vi.fn() }));

const open = (page: string) =>
  render(
    <MemoryRouter initialEntries={[`/settings?settings=${page}`]}>
      <AppRoutes />
    </MemoryRouter>,
  );
const root = document.documentElement;
const tokens = [...GROUNDS, ...INKS].map(({ token }) => token);

/** Black grounds and white inks: every pair is clear. */
const paint = () => {
  for (const { token } of GROUNDS) root.style.setProperty(token, '#000000');
  for (const { token } of INKS) root.style.setProperty(token, '#ffffff');
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const token of tokens) root.style.removeProperty(token);
  root.removeAttribute('data-theme');
  delete window.vetaosDesktop;
});

describe('The names in the browser store', () => {
  /** Every name the app writes, read from its source. A short "veta.word" is a named action, not a stored name. */
  function namesInSource(): string[] {
    const files = readdirSync(join(process.cwd(), 'src'), { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.tsx?$/.test(file) && !/__tests__|\.test\.|storageMap/.test(file),
    );
    const names = files.flatMap((file) =>
      [...readFileSync(join(process.cwd(), 'src', file), 'utf8').matchAll(/(['"`])((?:vetaos\.|veta\.\w+\.)[\w.]+)(?:\1|\$\{)/g)].map((match) => match[2]!),
    );
    return [...new Set(names)];
  }

  it('has words for every name the app uses', () => {
    const names = namesInSource();
    expect(names.length).toBeGreaterThan(15);
    for (const name of names) localStorage.setItem(name.endsWith('.') ? `${name}demo` : name, '1');
    const strangers = readStorageMap().keys!.filter((key) => key.old || key.about === 'Not named on this page');
    expect(strangers.map((key) => key.key)).toEqual([]);
  });

  it('never says of a name it does not know that nothing reads it', () => {
    localStorage.setItem('vetaos.from.tomorrow', '1');
    open('privacy');
    const table = screen.getByTestId('settings-privacy-keys');
    expect(table).toHaveTextContent('Not named on this page');
    expect(table).not.toHaveTextContent('nothing reads it');
  });

  it('lists what is not kept now by its words', () => {
    open('privacy');
    expect(screen.getByTestId('settings-privacy-none').children.length).toBeGreaterThan(ABOUT.length - 4);
  });
});

describe('The checks of the start', () => {
  const works = () => {
    vi.stubGlobal('CanvasRenderingContext2D', class {});
    vi.stubGlobal('AudioContext', class {});
  };

  it('greets by name when all is well', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 1, 19, 0) });
    works();
    paint();
    open('general');
    fireEvent.change(screen.getByTestId('settings-owner-name'), { target: { value: 'Test Pilot' } });
    const greeting = screen.getByTestId('settings-greeting');
    expect(greeting).toHaveTextContent('Good evening, Test Pilot.');
    expect(greeting).toHaveTextContent('Systems online.');
  });

  it('says not measured for a colour it could not read, and does not count it as well', () => {
    works();
    paint();
    root.style.setProperty(INKS[0]!.token, 'rgb(255 255 255)');
    open('general');
    expect(screen.getByTestId('settings-body')).toHaveTextContent('not measured');
    expect(screen.getByTestId('settings-body')).not.toHaveTextContent('all clear');
    expect(screen.getByTestId('settings-greeting')).toHaveTextContent('Online with 1 fault.');
  });

  it('says too low for a pair that is too low, also when another was not measured', () => {
    works();
    paint();
    root.style.setProperty(INKS[0]!.token, '#111111');
    root.style.setProperty(INKS[1]!.token, 'none');
    open('general');
    expect(screen.getByTestId('settings-body')).toHaveTextContent('too low');
  });
});

describe('The sound page', () => {
  const reading = { slices: [[-0.05, 0.05]] as const, peakDb: -26, seconds: 0.1 };

  it('keeps what was measured when one sound fails, and says how many are missing', async () => {
    vi.stubGlobal('OfflineAudioContext', class {});
    vi.mocked(measure).mockImplementation(async ([name]) => {
      if (name === SOUND_NAMES[2]) throw new Error('no');
      return reading;
    });
    open('notifications');
    const lanes = screen.getByTestId('settings-sound-lanes');
    await waitFor(() => expect(within(lanes).getAllByText(/dB/)).toHaveLength(SOUND_NAMES.length - 1));
    expect(within(lanes).getAllByText('not known')).toHaveLength(1);
    const body = screen.getByTestId('settings-body');
    expect(body).toHaveTextContent(`1 of ${SOUND_NAMES.length} sounds could not be measured`);
    expect(body).toHaveTextContent(`the ${SOUND_NAMES.length - 1} that were measured`);
    expect(body).not.toHaveTextContent('This browser cannot draw a sound');
  });

  it('does not take back "played" when the desk turns down a second press that is too fast', () => {
    const play = vi.spyOn(desk, 'play').mockReturnValueOnce(true).mockReturnValue(false);
    const state = desk.readSound();
    const spy = vi.spyOn(desk, 'readSound').mockReturnValue({ ...state, awake: true });
    open('notifications');
    const button = screen.getByTestId(`settings-sound-play-${SOUND_NAMES[0]}`);
    fireEvent.click(button);
    const said = screen.getByTestId('settings-body').textContent;
    fireEvent.click(button);
    expect(play).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalled();
    expect(screen.getByTestId('settings-body').textContent).toBe(said);
  });
});

describe('The look', () => {
  it('follows the theme when another part of the app changes it', async () => {
    open('appearance');
    const theme = within(screen.getByRole('group', { name: 'Theme' }));
    expect(theme.getByText('Dark').closest('button')).toHaveAttribute('aria-pressed', 'true');
    act(() => root.setAttribute('data-theme', 'light'));
    await waitFor(() => expect(theme.getByText('Light').closest('button')).toHaveAttribute('aria-pressed', 'true'));
    const row = within(screen.getByText('Every setting').closest('section')!).getByText('Theme').closest('div');
    expect(row).toHaveTextContent('light');
  });

  it('follows the reduced motion of the system while it is open', () => {
    const listeners = new Set<() => void>();
    let still = false;
    vi.stubGlobal('matchMedia', (media: string) => ({
      media,
      get matches() {
        return media.includes('reduced-motion') && still;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    open('appearance');
    expect(screen.queryByText('Your system asks for this, and it wins.')).toBeNull();
    act(() => {
      still = true;
      for (const listener of [...listeners]) listener();
    });
    expect(screen.getByText('Your system asks for this, and it wins.')).toBeInTheDocument();
    const list = within(screen.getByText('Every setting').closest('section')!);
    expect(list.getByText('Motion').closest('div')).toHaveTextContent('asked by your system');
    expect(list.getByText('Motion').closest('div')).not.toHaveTextContent('changed by you');
    act(() => {
      still = false;
      for (const listener of [...listeners]) listener();
    });
    expect(screen.queryByText('Your system asks for this, and it wins.')).toBeNull();
  });
});

describe('Copy and names', () => {
  it.each([
    ['connections', 'The source list could not be read.', 'source list unavailable'],
    ['stations', 'The station registry could not be read.', 'station registry unavailable'],
  ] as const)('says what is wrong on %s in its own words', (page, body, label) => {
    render(
      <MemoryRouter initialEntries={[`/settings?settings=${page}`]}>
        <StationProvider>
          <SettingsStation readState="unavailable" />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId(`settings-${page}-state`)).toHaveTextContent(body);
    expect(screen.getByTestId('settings-body')).toHaveTextContent(label);
    expect(screen.getByTestId('settings-body')).not.toHaveTextContent(/preferences/i);
  });

  it.each([
    ['ArrowUp', '↑'],
    ['ArrowDown', '↓'],
    ['ArrowLeft', '←'],
    ['ArrowRight', '→'],
    ['Escape', 'Esc'],
    [' ', 'Space'],
  ])('writes %s as the cap that carries it', (key, face) => {
    expect(answerFor({ key, ctrlKey: false, metaKey: false, altKey: false }, buildKeyMap())).toMatchObject({ shown: face });
  });

  it('lights the cap of an arrow that was pressed', () => {
    open('stations');
    fireEvent.click(screen.getByTestId('settings-keys-check'));
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(document.querySelector('[data-pressed]')).toHaveTextContent('↓');
  });

  it('lists the stations in the order of the shell', () => {
    open('stations');
    const rows = [...screen.getByTestId('settings-station-rows').children].map((row) => row.firstElementChild!.textContent);
    expect(rows).toEqual(STATIONS.map((station) => station.label));
  });
});

describe('The sources on the desktop', () => {
  const at = new Date(2026, 5, 1, 12, 0, 0);
  const machineAt = (checkedAt: string) => ({
    reachable: true,
    checkedAt,
    host: 'demo',
    os: { name: 'Demo OS', release: '1' },
    cpu: null,
    ramTotalGB: 16,
    uptimeSeconds: 10,
  });
  const before = (seconds: number) => new Date(at.getTime() - seconds * 1000).toISOString();
  const said = () => screen.getByTestId('settings-sources-text');
  const reread = async () => {
    act(() => void pressAction('settings.sources.reread'));
    await act(async () => {});
  };

  it('gives this machine the time the machine gave, and asks GitHub nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at });
    const github = vi.fn();
    const machine = vi.fn(async () => machineAt(before(47)));
    window.vetaosDesktop = {
      listWorkspaces: async () => ({ state: 'unavailable' }),
      machine,
      github: { read: github },
    } as unknown as typeof window.vetaosDesktop;
    open('connections');
    await waitFor(() => expect(said()).toHaveTextContent('This machineanswered 47s ago'));
    expect(screen.getByTestId('settings-connection-this-machine')).toHaveAttribute('data-status', 'connected');
    // The time is what the machine says, not when it was asked.
    machine.mockResolvedValue(machineAt(before(23)));
    await reread();
    expect(said()).toHaveTextContent('This machineanswered 23s ago');
    expect(screen.getByTestId('settings-connection-github')).toHaveAttribute('data-status', 'unknown');
    expect(said()).toHaveTextContent('GitHublast answer not known');
    expect(github).not.toHaveBeenCalled();
  });

  it('keeps the last answer of the machine when a later read fails, also after the page was closed', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at });
    const machine = vi.fn(async (): Promise<unknown> => machineAt(before(60)));
    window.vetaosDesktop = {
      listWorkspaces: async () => ({ state: 'unavailable' }),
      machine,
    } as unknown as typeof window.vetaosDesktop;
    const view = open('connections');
    const body = () => screen.getByTestId('settings-body');
    await waitFor(() => expect(body()).toHaveTextContent('2 of 7'));
    machine.mockRejectedValue(new Error('away'));
    await reread();
    const check = () => {
      expect(body()).toHaveTextContent('2 of 7');
      expect(body()).toHaveTextContent('1 not the last time');
      expect(screen.getByTestId('settings-connection-this-machine')).toHaveAttribute('data-status', 'silent');
      expect(screen.getByTestId('settings-connection-this-machine')).toHaveTextContent('No answer now');
      expect(said()).toHaveTextContent('This machineIt did not answer · last answered 1m ago');
    };
    check();
    view.unmount();
    open('connections');
    await act(async () => {});
    check();
  });

  it('keeps the last answer of the ledger when a later read fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at });
    const listRuns = vi.fn(async (): Promise<unknown> => ({ state: 'live', source: 'engine_ledger', fetched_at: before(12), runs: [] }));
    window.vetaosDesktop = {
      listWorkspaces: async () => ({ state: 'unavailable' }),
      listRuns,
    } as unknown as typeof window.vetaosDesktop;
    open('connections');
    await waitFor(() => expect(said()).toHaveTextContent('Run ledgeranswered 12s ago'));
    listRuns.mockResolvedValue({ state: 'unavailable' });
    await reread();
    await waitFor(() => expect(said()).toHaveTextContent('Run ledgerIt did not answer · last answered 12s ago'));
    listRuns.mockResolvedValue({ state: 'denied' });
    await reread();
    await waitFor(() => expect(said()).toHaveTextContent('Run ledgerIt refused this read · last answered 12s ago'));
  });

  it('does not call a machine that gave nonsense connected', async () => {
    window.vetaosDesktop = {
      listWorkspaces: async () => ({ state: 'unavailable' }),
      machine: async () => ({ reachable: true }),
    } as unknown as typeof window.vetaosDesktop;
    open('connections');
    await waitFor(() => expect(screen.getByTestId('settings-connection-this-machine')).toHaveTextContent('It did not answer'));
    expect(screen.getByTestId('settings-connection-run-ledger')).toHaveTextContent('This desktop app does not offer it');
    expect(screen.getByTestId('settings-connection-this-machine')).toHaveAttribute('data-status', 'not connected');
  });
});

describe('Red', () => {
  it('is used nowhere on this screen: nothing here is critical', () => {
    const folder = join(process.cwd(), 'src/stations/settings');
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.(css|tsx?)$/.test(file) && !file.includes('__tests__'),
    );
    expect(files.length).toBeGreaterThan(20);
    const red = files.filter((file) => /--hv-status-offline|--status-critical|tone="fail"|: 'fail'/.test(readFileSync(join(folder, file), 'utf8')));
    expect(red).toEqual([]);
  });

  it('is not the mark of a source that refused a read, and it is not called a fault', async () => {
    window.vetaosDesktop = {
      listWorkspaces: async () => ({ state: 'unavailable' }),
      listRuns: async () => ({ state: 'denied' }),
    } as unknown as typeof window.vetaosDesktop;
    open('connections');
    await waitFor(() => expect(screen.getByTestId('settings-connection-run-ledger')).toHaveTextContent('Refused'));
    expect(screen.getByTestId('settings-sources-text')).toHaveTextContent('Run ledgernever answered');
  });
});

describe('What is kept, and where', () => {
  const none = () => screen.getByTestId('settings-privacy-none');
  const store = (savedAt: string) => ({
    cache: {
      read: vi.fn(async () => ({
        state: 'cached',
        savedAt,
        snapshot: {
          source: 'savant_live_snapshot',
          fetched_at: savedAt,
          workspaces: [{ workspace_id: 'w1', name: 'Secret workspace', status: 'active' }],
        },
      })),
      write: vi.fn(),
    },
    draft: { read: vi.fn(async () => ({ state: 'absent' })), write: vi.fn(), delete: vi.fn() },
  });

  it('sees at once what this window itself has stored', async () => {
    open('privacy');
    expect(none()).toHaveTextContent('Mute');
    fireEvent.keyDown(document.body, { key: 'm' });
    expect(localStorage.getItem('vetaos.sound.muted')).toBe('true');
    await waitFor(() => expect(screen.getByTestId('settings-privacy-keys')).toHaveTextContent('vetaos.sound.muted'), { timeout: 500 });
    expect(none()).not.toHaveTextContent('Mute');
    act(() => desk.setMuted(false));
  });

  it('sees within a second what was stored without a press', async () => {
    vi.useFakeTimers();
    open('privacy');
    localStorage.setItem('vetaos.brief.lastVisit', '{}');
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByTestId('settings-privacy-keys')).toHaveTextContent('vetaos.brief.lastVisit');
  });

  it('shows no value of a setting on the page that promises none', () => {
    localStorage.setItem('vetaos.v4.theme', 'light');
    localStorage.setItem('vetaos.sound.volume', '0.85');
    open('privacy');
    expect(screen.getByTestId('settings-privacy-note')).toHaveTextContent('No value is shown on this page');
    expect(screen.queryByText('Every setting')).toBeNull();
    expect(within(screen.getByTestId('settings-body')).queryByText('light')).toBeNull();
  });

  it('says in the desktop app that it also keeps a file, how long, and that clearing the browser leaves it', async () => {
    const savedAt = new Date(Date.now() - 3 * 3_600_000).toISOString();
    const files = store(savedAt);
    window.vetaosDesktop = {
      listWorkspaces: async () => ({ state: 'unavailable' }),
      store: files,
    } as unknown as typeof window.vetaosDesktop;
    open('privacy');
    const place = (id: string) => screen.getByTestId(`settings-privacy-place-${id}`);
    await waitFor(() => expect(place('workspaces')).toHaveTextContent('saved 3h ago'));
    expect(place('workspaces')).toHaveTextContent('Shown for 7 days');
    // The app says the same for empty, too old and unreadable: so the page cannot say that there is none.
    expect(place('recording')).toHaveTextContent('not known');
    expect(screen.getByTestId('settings-privacy-places')).not.toHaveTextContent('none');
    expect(place('recording')).toHaveTextContent('No end date');
    const body = screen.getByTestId('settings-body');
    expect(body).toHaveTextContent('clearing the browser does not touch it');
    expect(body).not.toHaveTextContent('Secret workspace');
    expect(screen.getByTestId('settings-privacy-row-data-storage')).toHaveTextContent('This browser and an app file');
    expect(files.cache.write).not.toHaveBeenCalled();
    expect(files.draft.delete).not.toHaveBeenCalled();
  });

  it('says in a browser that it cannot see the file of the desktop app, never that there is none', () => {
    open('privacy');
    expect(screen.getByTestId('settings-privacy-row-data-storage')).toHaveTextContent('In this browser');
    expect(screen.getByTestId('settings-privacy-place-workspaces')).toHaveTextContent('not seen from here');
    expect(screen.getByTestId('settings-privacy-places')).not.toHaveTextContent('none');
  });
});
