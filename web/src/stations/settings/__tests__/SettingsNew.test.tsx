import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import { readMotionLevel } from '../../../motion';
import { readOwnerName } from '../../../shell/boot/bootPlan';
import { readSound, setMuted, setVolume, SOUND_NAMES } from '../../../sound';
import { contrast } from '../contrast';
import { setEffectLevel } from '../effects';
import { answerFor, buildKeyMap } from '../keyMap';
import { readStorageMap } from '../storageMap';

const open = (page: string) =>
  render(
    <MemoryRouter initialEntries={[`/settings?settings=${page}`]}>
      <AppRoutes />
    </MemoryRouter>,
  );

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => {
    setEffectLevel('full');
    setMuted(false);
    setVolume(0.7);
  });
  document.documentElement.removeAttribute('data-motion');
});

describe('The name of the owner', () => {
  it('is empty at first, is what the cold start reads, and can be forgotten', () => {
    open('general');
    const field = screen.getByTestId('settings-owner-name');
    expect(field).toHaveValue('');
    expect(readOwnerName()).toBeNull();
    expect(screen.queryByTestId('settings-owner-name-clear')).toBeNull();

    fireEvent.change(field, { target: { value: 'Test Pilot' } });
    expect(readOwnerName()).toBe('Test Pilot');
    // This test browser has no canvas, no sound and no colours: the greeting names them instead of a welcome.
    expect(screen.getByTestId('settings-greeting')).toHaveTextContent('Online with 3 faults.');

    fireEvent.click(screen.getByTestId('settings-owner-name-clear'));
    expect(field).toHaveValue('');
    expect(readOwnerName()).toBeNull();
  });

  it('says so when the browser does not keep it', () => {
    open('general');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    fireEvent.change(screen.getByTestId('settings-owner-name'), { target: { value: 'Test Pilot' } });
    expect(screen.getByText('Not kept: the browser blocks storage.')).toBeInTheDocument();
  });
});

describe('Motion and effects', () => {
  it('sets the motion level that the app reads', () => {
    open('appearance');
    const motion = screen.getByRole('group', { name: 'Motion level' });
    fireEvent.click(within(motion).getByText('Calm'));
    expect(readMotionLevel()).toBe('calm');
    fireEvent.click(within(motion).getByText('Still'));
    expect(readMotionLevel()).toBe('still');
    expect(screen.getByTestId('settings-toggle-reduced-motion')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('settings-motion-play')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(motion).getByText('Full'));
    expect(readMotionLevel()).toBe('full');
  });

  it('puts the effect level on the root and keeps it, apart from motion', () => {
    open('appearance');
    const effects = screen.getByRole('group', { name: 'Effect level' });
    expect(document.documentElement).not.toHaveAttribute('data-effects');
    fireEvent.click(within(effects).getByText('Calm'));
    expect(document.documentElement).toHaveAttribute('data-effects', 'calm');
    expect(localStorage.getItem('vetaos.effects.level')).toBe('calm');
    fireEvent.click(within(effects).getByText('Still'));
    expect(document.documentElement).toHaveAttribute('data-effects', 'still');
    expect(readMotionLevel()).toBe('full');
  });

  it('refuses a level that does not exist', () => {
    open('appearance');
    act(() => void pressAction('settings.effects.set', 'loud'));
    expect(document.documentElement).not.toHaveAttribute('data-effects');
  });
});

describe('The sound mixer', () => {
  it('sets the volume and mute of the sound desk', () => {
    open('notifications');
    fireEvent.change(screen.getByTestId('settings-sound-volume'), { target: { value: '40' } });
    expect(readSound().volume).toBeCloseTo(0.4);
    const mute = screen.getByTestId('settings-sound-mute');
    fireEvent.click(mute);
    expect(mute).toHaveAttribute('aria-checked', 'true');
    expect(readSound()).toMatchObject({ muted: true });
    expect(readSound().volume).toBeCloseTo(0.4);
    for (const name of SOUND_NAMES) {
      expect(screen.getByTestId(`settings-sound-play-${name}`)).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('says UNKNOWN where the browser cannot draw a sound, never a made-up level', () => {
    open('notifications');
    const lanes = screen.getByTestId('settings-sound-lanes');
    expect(lanes).not.toHaveTextContent(/dB/);
    expect(within(lanes).getAllByText('not known')).toHaveLength(SOUND_NAMES.length);
  });
});

describe('The key map', () => {
  const line = (key: string, place: 'every screen' | 'Engine' | 'stations', mod = false) => ({
    mod,
    key,
    shown: key,
    what: `${place} ${key}`,
    place,
    later: false,
  });

  it('has no conflict in the keys the app ships', () => {
    expect(buildKeyMap().filter((binding) => binding.verdict === 'conflict')).toEqual([]);
    open('stations');
    expect(screen.getByTestId('settings-keys-sum')).toHaveTextContent('No conflicts');
  });

  it('finds two uses of one key, but not in two places that never meet', () => {
    const clash = buildKeyMap([line('x', 'every screen'), line('x', 'Engine')]);
    expect(clash.map((binding) => binding.verdict)).toEqual(['conflict', 'conflict']);
    expect(clash[0]!.note).toContain('Engine x');
    const apart = buildKeyMap([line('x', 'Engine'), line('x', 'stations')]);
    expect(apart.map((binding) => binding.verdict)).toEqual(['clear', 'clear']);
  });

  it('knows keys that the system or the browser keeps', () => {
    expect(buildKeyMap([line(' ', 'every screen', true)], true, true)[0]).toMatchObject({ verdict: 'conflict' });
    expect(buildKeyMap([line('t', 'every screen', true)], true, false)[0]).toMatchObject({ verdict: 'conflict' });
    expect(buildKeyMap([line('t', 'every screen', true)], false, false)[0]).toMatchObject({ verdict: 'clear' });
    expect(buildKeyMap([line('1', 'every screen', true)], true, false)[0]).toMatchObject({ verdict: 'shared' });
  });

  it('checks a pressed key without letting it act', () => {
    open('stations');
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    fireEvent.click(screen.getByTestId('settings-keys-check'));
    fireEvent.keyDown(document.body, { key: '2', ctrlKey: true });
    window.removeEventListener('keydown', seen);
    expect(seen).not.toHaveBeenCalled();
    expect(screen.getByTestId('settings-station')).toBeInTheDocument();
    expect(screen.getByTestId('settings-keys-answer')).toHaveTextContent('Go to a station');
    expect(screen.getByTestId('settings-keys-check')).toHaveAttribute('aria-pressed', 'false');
  });

  it('says free for a key that nobody uses and nothing for a modifier alone', () => {
    const map = buildKeyMap();
    const press = (key: string) => ({ key, ctrlKey: false, metaKey: false, altKey: false });
    expect(answerFor(press('q'), map)).toMatchObject({ verdict: 'free', uses: [] });
    expect(answerFor(press('Shift'), map)).toBeNull();
  });
});

describe('The sources', () => {
  it('counts only what has answered, and gives a reason for the rest', () => {
    open('connections');
    expect(screen.getByTestId('settings-connection-settings-store')).toHaveAttribute('data-status', 'connected');
    expect(screen.getByTestId('settings-connection-engine-workspaces')).toHaveAttribute('data-status', 'unknown');
    expect(screen.getByTestId('settings-connection-run-ledger')).toHaveTextContent('Only the desktop app has it');
    expect(screen.getByTestId('settings-body')).toHaveTextContent('1 of 7');
    const said = screen.getByTestId('settings-sources-text');
    expect(said.textContent?.match(/never answered/g)).toHaveLength(12);
    expect(said).toHaveTextContent('Engine workspaceslast answer not known');
  });

  it('has read again as a named action', () => {
    open('connections');
    expect(listActions()).toContain('settings.sources.reread');
    fireEvent.click(screen.getByTestId('settings-sources-reread'));
    expect(screen.getByTestId('settings-connection-settings-store')).toHaveAttribute('data-status', 'connected');
  });
});

describe('What the browser keeps', () => {
  it('shows names and sizes, never a value, and marks what nothing reads', () => {
    localStorage.setItem('vetaos.profile.name', 'Secret Pilot');
    localStorage.setItem('vetaos.v5.glassMode', '1');
    localStorage.setItem('another.app', 'x');
    open('privacy');
    const table = screen.getByTestId('settings-privacy-keys');
    expect(table).toHaveTextContent('vetaos.profile.name');
    expect(table).toHaveTextContent(String('vetaos.profile.name'.length + 'Secret Pilot'.length));
    expect(table).toHaveTextContent('nothing reads it');
    expect(table).not.toHaveTextContent('another.app');
    expect(document.body.textContent).not.toContain('Secret Pilot');
  });

  it('says not known when the browser refuses', () => {
    vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('blocked');
    });
    localStorage.setItem('vetaos.v4.theme', 'dark');
    expect(readStorageMap().keys).toBeNull();
  });
});

it('measures contrast as WCAG does', () => {
  expect(contrast('#000', '#fff')).toBeCloseTo(21);
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  expect(contrast('red', '#fff')).toBeNull();
});

it('moves through the groups with Up and Down', () => {
  open('general');
  const first = screen.getByTestId('settings-tab-general');
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowUp' });
  expect(screen.getByTestId('settings-tab-connections')).toHaveFocus();
  fireEvent.keyDown(screen.getByTestId('settings-tab-connections'), { key: 'ArrowDown' });
  expect(first).toHaveFocus();
});
