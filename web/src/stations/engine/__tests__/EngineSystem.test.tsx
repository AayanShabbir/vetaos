import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import type { DesktopRequestBridge } from '../../../requests/requestAdapter';
import { HOLD_MS } from '../system/StopEverything';
import { defaultsKey, MACHINE_INFO, REVIEW_ORDER, ROLE_FACTS, type LimitFact } from '../system/systemData';
import { agoText, episodes, episodeText, MACHINE_RECORDS, signalOf, STEPS, verdictOf } from '../system/systemSample';

function renderSystem() {
  return render(
    <MemoryRouter initialEntries={['/engine/system']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('Engine System', () => {
  beforeEach(() => {
    window.localStorage.clear();
    for (const attr of ['data-motion', 'data-contrast', 'data-transparency']) {
      document.documentElement.removeAttribute(attr);
    }
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the Rig settings, with no measured number outside the example day', () => {
    renderSystem();
    expect(document.getElementById('panel-system')).toBeInTheDocument();

    const rig = document.getElementById('system-rig')!;
    expect(rig).not.toHaveTextContent('GTX');
    expect(rig).toHaveTextContent('Not checked');
    expect(rig.dataset.state).toBe('unknown');
    expect(document.querySelectorAll('#system-rig [role="meter"]')).toHaveLength(0);
    expect(document.getElementById('system-load')).toBeNull();
    expect(document.getElementById('system-output')).toBeNull();
    expect(document.getElementById('system-storage')).toBeNull();
    expect(document.getElementById('panel-system')).not.toHaveTextContent('Not read yet');
    // Every gauge and lane stands in the one panel that says SAMPLE, and its verdict says so too.
    const figures = [...document.querySelectorAll<HTMLElement>('#panel-system figure, #panel-system [data-lane]')];
    expect(figures).toHaveLength(10);
    for (const figure of figures) expect(figure.closest<HTMLElement>('[data-state]')!.dataset.state).toBe('sample');
    expect(document.getElementById('system-recorder')).toHaveTextContent('Example: 7 of 7 services well');

    const roles = document.getElementById('system-runtimes')!;
    expect(roles).toHaveTextContent('modules/harnesses/roles.toml');
    expect(roles).toHaveTextContent('Read-only');
    expect(roles).toHaveTextContent('lead · core · review');
    expect(roles).toHaveTextContent('Review order: codex → opencode → claude');
    expect(document.querySelectorAll('#system-runtime-rows tbody tr')).toHaveLength(9);
    expect(roles).toHaveTextContent('On Rig');
    expect(roles.querySelectorAll('tbody tr')[0]).toHaveTextContent('No');
    expect(roles.querySelectorAll('tbody tr')[1]).toHaveTextContent('Yes');

    const limits = document.getElementById('system-limits')!;
    expect(limits).toHaveTextContent('Runs at the same time');
    expect(limits).toHaveTextContent('use not known · 4');
    expect(document.querySelectorAll('#panel-system [data-state="live"]')).not.toHaveLength(0);
    for (const panel of document.querySelectorAll('#panel-system section[data-state="live"]')) {
      expect(['system-request-defaults', 'system-optics-studio']).toContain(panel.id);
    }
    expect(limits).toHaveTextContent('1–20 runs');
    expect(limits).toHaveTextContent('5–480 min');
    expect(limits).toHaveTextContent('Read-only');

    const access = document.getElementById('system-security-posture')!;
    expect(access).toHaveTextContent('Read-only');
    expect(access).toHaveTextContent('VETA_ENGINE_DSN');
    expect(access).toHaveTextContent('Not reported');
    expect(access).not.toHaveTextContent('postgresql://');
    expect(access.querySelectorAll('#system-access-keys li')).toHaveLength(5);

    expect(document.getElementById('system-mcp-hooks')).toHaveTextContent(
      'MCP servers and hooks live in each coding harness',
    );
    expect(document.getElementById('panel-system')).toHaveTextContent('Example data');
    expect(document.getElementById('panel-system')!.textContent!.match(/Example data/g) ?? []).toHaveLength(1);
  });

  it('changes every card when the machine switcher moves', () => {
    renderSystem();
    fireEvent.click(document.getElementById('system-machine-mac')!);
    expect(document.getElementById('system-rig')).toHaveTextContent('desktop/src/ledgerReadService.mjs');
    expect(document.getElementById('system-rig')).not.toHaveTextContent('compose.rig.yml');
    expect(document.getElementById('system-runtimes')).toHaveTextContent('On Mac');
    expect(document.getElementById('system-code')).toHaveTextContent('MAX_LIST_LIMIT = 200');
    expect(document.getElementById('system-security-posture')).toHaveTextContent('VETAOS_ENGINE_SESSION_TOKEN');
    expect(document.getElementById('system-mcp-hooks')).toHaveTextContent('on this machine');
    expect(document.getElementById('system-default-harness-claude')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('panel-system')).toHaveTextContent('Mac machine · Local snapshot · Example data');

    fireEvent.click(document.getElementById('system-machine-cloud')!);
    expect(document.getElementById('system-rig')).toHaveTextContent('Provider-hosted harnesses');
    expect(document.getElementById('system-code')).toHaveTextContent('1 <= max_runs <= 20');
    expect(document.getElementById('system-security-posture')).toHaveTextContent('Harness provider keys');
    expect(document.getElementById('system-mcp-hooks')).toHaveTextContent('Provider-side harness configuration');
    expect(document.getElementById('system-default-harness-perplexity')).toHaveAttribute('aria-pressed', 'true');
  });

  it('saves request defaults per machine in localStorage and resets them', () => {
    renderSystem();
    fireEvent.click(document.getElementById('system-default-harness-deepseek')!);
    fireEvent.change(document.getElementById('system-budget-minutes')!, { target: { value: '45' } });
    expect(JSON.parse(window.localStorage.getItem(defaultsKey('rig'))!)).toEqual({
      harness: 'deepseek',
      minutes: 45,
    });
    expect(document.getElementById('system-defaults-note')).toHaveTextContent('Saved on this device only');

    fireEvent.click(document.getElementById('system-machine-mac')!);
    expect(document.getElementById('system-default-harness-claude')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('system-budget-minutes')).toHaveValue(30);

    fireEvent.click(document.getElementById('system-machine-rig')!);
    expect(document.getElementById('system-default-harness-deepseek')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('system-budget-minutes')).toHaveValue(45);

    fireEvent.change(document.getElementById('system-budget-minutes')!, { target: { value: '999' } });
    expect(JSON.parse(window.localStorage.getItem(defaultsKey('rig'))!)).toEqual({
      harness: 'deepseek',
      minutes: 45,
    });
    fireEvent.blur(document.getElementById('system-budget-minutes')!);
    expect(document.getElementById('system-budget-minutes')).toHaveValue(480);
    expect(JSON.parse(window.localStorage.getItem(defaultsKey('rig'))!)).toEqual({
      harness: 'deepseek',
      minutes: 480,
    });

    fireEvent.click(document.getElementById('system-defaults-reset')!);
    expect(window.localStorage.getItem(defaultsKey('rig'))).toBeNull();
    expect(document.getElementById('system-budget-minutes')).toHaveValue(30);
    expect(document.getElementById('system-default-harness-codex')).toHaveAttribute('aria-pressed', 'true');
  });

  it('says what is kept: built-in values, saved ones, or a save that failed', () => {
    renderSystem();
    const note = () => document.getElementById('system-defaults-note');
    expect(note()).toHaveTextContent('Built-in values, nothing saved');
    expect(document.getElementById('system-request-defaults')).toHaveTextContent('The request form does not read this yet');
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    try {
      fireEvent.change(document.getElementById('system-budget-minutes')!, { target: { value: '45' } });
      expect(note()).toHaveTextContent('Not saved: this window cannot store it');
    } finally {
      full.mockRestore();
    }
    fireEvent.change(document.getElementById('system-budget-minutes')!, { target: { value: '50' } });
    expect(note()).toHaveTextContent('Saved on this device only');
  });

  it('shows the code of every limit and the file of every key below 2400px, where their rows have no room', () => {
    renderSystem();
    const code = document.getElementById('system-code')!;
    expect(code.hidden).toBe(true);
    fireEvent.click(document.getElementById('system-show-code')!);
    expect(code.hidden).toBe(false);
    for (const machine of ['mac', 'rig', 'cloud'] as const) {
      fireEvent.click(document.getElementById(`system-machine-${machine}`)!);
      for (const limit of MACHINE_INFO[machine].limits) {
        for (const text of [limit.file, ...limit.code]) expect(code).toHaveTextContent(text);
        const row = [...document.querySelectorAll<HTMLElement>('#system-limits-list li')].find((item) => item.textContent?.includes(limit.label));
        expect(row?.title).toContain(limit.code[0]);
      }
      for (const key of MACHINE_INFO[machine].keys) if (key.ref.includes('/')) expect(code).toHaveTextContent(key.name);
    }
  });

  it('toggles optics switches onto the document root', () => {
    renderSystem();
    fireEvent.click(document.getElementById('sys-switch-motion')!);
    expect(document.getElementById('sys-switch-motion')).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced');

    fireEvent.click(document.getElementById('sys-switch-contrast')!);
    expect(document.documentElement.getAttribute('data-contrast')).toBe('more');

    fireEvent.click(document.getElementById('sys-switch-transparency')!);
    expect(document.documentElement.getAttribute('data-transparency')).toBe('reduced');
    expect(document.getElementById('system-optics-readout')).toHaveTextContent('Theme');
  });

  it('has no switch that does nothing', () => {
    renderSystem();
    const ids = [...document.querySelectorAll('[role="switch"]')].map((item) => item.id);
    expect(ids).toEqual(['sys-switch-motion', 'sys-switch-contrast', 'sys-switch-transparency']);
    expect(document.getElementById('panel-system')).not.toHaveTextContent(/earth|glass|fringe|tilt|sky/i);
  });

  it('shows everything side by side at 2400px and up, and one reference part at a time below', () => {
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
    const parts = ['system-rig', 'system-runtimes', 'system-mcp-hooks', 'system-optics-studio'];
    const shown = () => parts.filter((id) => !document.getElementById(id)!.hidden);
    try {
      renderSystem();
      expect(document.querySelectorAll('#panel-system [data-columns] > div')).toHaveLength(3);
      expect(document.querySelector('#panel-system [data-columns]')).toHaveAttribute('data-columns', '3');
      // The checked-in config files with their real text.
      expect(document.querySelectorAll('#panel-system pre')).toHaveLength(3);
      expect(document.querySelector('#panel-system pre')?.textContent).toContain('may_dispatch');
      expect(shown()).toEqual(parts);
      expect(document.getElementById('system-show-roles')).toBeNull();
    } finally {
      window.matchMedia = real;
    }
    cleanup();
    renderSystem();
    expect(document.querySelectorAll('#panel-system [data-columns] > div')).toHaveLength(2);
    expect(shown()).toEqual(['system-rig']);
    fireEvent.click(document.getElementById('system-show-roles')!);
    expect(shown()).toEqual(['system-runtimes']);
    fireEvent.click(document.getElementById('system-show-files')!);
    expect(shown()).toEqual([]);
    expect(document.querySelector('#panel-system pre')?.textContent).toContain('may_dispatch');
    act(() => {
      expect(pressAction('system.show', 'appearance')).toEqual({ ok: true });
    });
    expect(shown()).toEqual(['system-optics-studio']);
    expect(pressAction('system.show', 'nothing')).toMatchObject({ ok: false });
  });

  it('moves the minute budget with the slider and the number together', () => {
    renderSystem();
    fireEvent.change(document.getElementById('system-budget-slider')!, { target: { value: '120' } });
    expect(document.getElementById('system-budget-minutes')).toHaveValue(120);
    expect(JSON.parse(window.localStorage.getItem(defaultsKey('rig'))!)).toMatchObject({ minutes: 120 });
    fireEvent.change(document.getElementById('system-budget-minutes')!, { target: { value: '60' } });
    expect(document.getElementById('system-budget-slider')).toHaveValue('60');
  });
});

describe('System facts', () => {
  const read = (file: string) => readFileSync(resolve(process.cwd(), '..', file), 'utf8');

  it.each(Object.values(MACHINE_INFO).flatMap((info) => info.limits.map((limit) => [info.label, limit] as const)))(
    '%s limit still stands in the code: $label',
    (_machine, limit) => {
      for (const code of limit.code) expect(read(limit.file)).toContain(code);
    },
  );

  /** What a limit says on the screen, in bytes, seconds or plain numbers. */
  const UNITS: Record<string, number> = { KiB: 1024, MiB: 1024 ** 2, s: 1, chars: 1 };
  const onScreen = (limit: LimitFact) =>
    limit.kind === 'range'
      ? [limit.min, limit.max]
      : limit.value.split(' · ').map((part) => {
          const [count, unit] = part.split(' ');
          return Number(count) * (unit ? UNITS[unit]! : 1);
        });
  /** The same from the line of code: `5 <= x <= 480`, `X_MS = 5000`, `X = 20 * 1024 * 1024`, `"X", "900"`. */
  const inCode = (code: string) => {
    const range = /^(\d+) <= \w+ <= (\d+)$/.exec(code);
    if (range) return [Number(range[1]), Number(range[2])];
    const sum = code.split(/>=|=|,/).pop()!.replace(/["_\s]/g, '').replace('MIB', String(1024 ** 2));
    const value = sum.split('*').reduce((product, factor) => product * Number(factor), 1);
    return [/_MS =/.test(code) ? value / 1000 : value];
  };

  it.each(Object.values(MACHINE_INFO).flatMap((info) => info.limits.map((limit) => [info.label, limit] as const)))(
    '%s limit shows the number of its code: $label',
    (_machine, limit) => {
      expect(onScreen(limit)).toEqual(limit.code.flatMap(inCode));
    },
  );

  it('shows the roles and the review order of roles.toml', () => {
    const toml = read('modules/harnesses/roles.toml');
    const list = (text: string) => text.split(',').map((item) => item.trim().replaceAll('"', ''));
    const roles = [...toml.matchAll(/^\[(\w+)\]\nkinds = \[(.*)\]\nmay_dispatch = \[(.*)\]$/gm)];
    expect(roles.map((role) => ({ key: role[1], kinds: list(role[2]!), mayDispatch: list(role[3]!) }))).toEqual(ROLE_FACTS);
    expect(list(/^order = \[(.*)\]$/m.exec(toml)![1]!)).toEqual([...REVIEW_ORDER]);
  });

  it('names only keys that the named file uses', () => {
    for (const key of Object.values(MACHINE_INFO).flatMap((info) => info.keys)) {
      if (existsSync(resolve(process.cwd(), '..', key.ref))) expect(read(key.ref)).toContain(key.name);
      else expect(MACHINE_INFO.cloud.keys).toContain(key);
    }
  });
});

describe('System recorder', () => {
  const field = () => screen.getByTestId('system-recorder');
  const panel = () => document.getElementById('system-recorder')!;

  beforeEach(() => window.localStorage.clear());
  afterEach(cleanup);

  it('answers in one word, and says that the day is an example', () => {
    renderSystem();
    expect(panel().dataset.state).toBe('sample');
    expect(panel()).toHaveTextContent('The real health is not checked');
    expect(screen.getByTestId('system-verdict')).toHaveTextContent('Sound');

    fireEvent.click(document.getElementById('system-machine-mac')!);
    expect(screen.getByTestId('system-verdict')).toHaveTextContent('Not sound');
    expect(panel()).toHaveTextContent('1 failed');
    expect(panel()).toHaveTextContent('Model server failed for 2 h: memory ran out');

    fireEvent.click(document.getElementById('system-machine-cloud')!);
    expect(panel().dataset.state).toBe('unknown');
    expect(screen.getByTestId('system-verdict')).toHaveTextContent('Not known');
    // Unknown is never 0.
    expect(within(panel()).getAllByText(/^not known, scale 0 to 100%/)).toHaveLength(3);
    expect(panel()).not.toHaveTextContent('0–');
  });

  it('reads the whole column at the cursor, with the keys', () => {
    renderSystem();
    const dial = () => within(panel()).getByRole('figure', { name: 'Memory' }).querySelector(':scope > .sr-only');
    const now = MACHINE_RECORDS.rig.memory.values[STEPS - 1];
    expect(dial()).toHaveTextContent(`${now}%`);
    act(() => field().focus());
    for (let press = 0; press < 5; press += 1) fireEvent.keyDown(field(), { key: 'PageUp' });
    expect(field().getAttribute('aria-valuetext')).toMatch(/^12 h 30 min ago: .*Runner working/);
    fireEvent.keyDown(field(), { key: 'PageDown' });
    expect(field().getAttribute('aria-valuetext')).toMatch(/^10 h ago: .*Runner needs you/);
    expect(dial()).toHaveTextContent(`${MACHINE_RECORDS.rig.memory.values[STEPS - 1 - 40]}%`);
    act(() => field().blur());
    expect(dial()).toHaveTextContent(`${now}%`);
  });

  it('judges an old reading like the newest one', () => {
    renderSystem();
    fireEvent.click(document.getElementById('system-machine-mac')!);
    const dial = () => within(panel()).getByRole('figure', { name: 'Memory' });
    const stroke = () => [...dial().querySelectorAll('path')].map((path) => path.style.stroke).find(Boolean);
    expect(dial()).toHaveTextContent('critical');
    const red = stroke();
    act(() => field().focus());
    fireEvent.keyDown(field(), { key: 'ArrowLeft' });
    expect(field().getAttribute('aria-valuetext')).toMatch(/^15 min ago: /);
    expect(dial()).toHaveTextContent('critical');
    expect(stroke()).toBe(red);
    fireEvent.keyDown(field(), { key: 'Home' });
    expect(dial()).toHaveTextContent('healthy');
    expect(stroke()).not.toBe(red);
    expect(signalOf({ values: [null], usual: null, critical: 95 }, 0)).toBeUndefined();
  });

  it('draws a reading of 0 as a line at the foot, unlike no reading', () => {
    renderSystem();
    fireEvent.click(document.getElementById('system-machine-mac')!);
    const step = MACHINE_RECORDS.mac.load.values.indexOf(0);
    expect(step).toBeGreaterThan(-1);
    const edge = panel().querySelectorAll('[data-gauge="load"] g')[step]!.lastElementChild!;
    expect(edge).toHaveAttribute('y', '100%');
    expect(edge).toHaveAttribute('transform', 'translate(0 -2)');
  });

  it('gives every reason for its word', () => {
    const { rig } = MACHINE_RECORDS;
    const hot = verdictOf({ ...rig, memory: { ...rig.memory, values: [97] } });
    expect(hot).toEqual({ signal: { tone: 'fail', word: 'Not sound' }, fact: '7 of 7 services well · memory critical' });
    const blind = verdictOf({ ...rig, disk: { ...rig.disk, values: [null] } });
    expect(blind).toEqual({ signal: { tone: 'idle', word: 'Not known' }, fact: '7 of 7 services well · disk not read' });
  });

  it('judges only what it is given', () => {
    const { rig } = MACHINE_RECORDS;
    const one = (moment: 'ok' | 'wait' | 'fail' | null) => ({
      ...rig,
      lanes: [...rig.lanes, { id: 'x', name: 'X', moments: [moment] }],
    });
    expect(verdictOf(one('ok')).signal.word).toBe('Sound');
    expect(verdictOf(one('wait')).signal.word).toBe('Needs you');
    expect(verdictOf(one('fail')).signal.word).toBe('Not sound');
    expect(verdictOf(one(null)).signal.word).toBe('Not known');
    expect(agoText(STEPS - 1)).toBe('now');
    expect(agoText(STEPS - 6)).toBe('1 h 15 min ago');
    expect(episodes(rig.lanes).map(episodeText)).toEqual([
      'Runner waited for you 11 h 15 min ago, for 1 h 45 min: the STOP file was left in place',
    ]);
  });
});

describe('Stop everything', () => {
  const row = (id: string, state: string, runs: string[]) => ({
    request_id: id,
    state,
    reason: null,
    checked: false,
    kind: 'change',
    goal: `Goal of ${id}`,
    repo: 'vetaos',
    lead_harness: 'claude',
    harnesses: ['claude'],
    runs_used: 1,
    max_runs: 6,
    created_at: '2026-12-23T10:00:00.000Z',
    deadline_at: null,
    run_states: runs,
  });
  const live = (requests: unknown[], next: string | null = null) => ({
    state: 'live',
    fetched_at: new Date().toISOString(),
    requests,
    next,
  });
  const list = vi.fn();
  const stopAll = vi.fn();
  const button = () => screen.getByTestId('system-stop-everything');
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const open = async () => {
    renderSystem();
    await wait(10);
  };
  const hold = async (ms: number) => {
    fireEvent.pointerDown(button(), { button: 0 });
    await wait(ms);
    fireEvent.pointerUp(button());
    await wait(10);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    list.mockReset().mockImplementation(async () =>
      // As the engine sends them: each different state of the runs once, however many runs are in it.
      live([row('req-3', 'active', ['queued', 'running']), row('req-2', 'draft', []), row('req-1', 'needs_owner', [])]),
    );
    stopAll.mockReset().mockResolvedValue({ state: 'accepted' });
    window.vetaosDesktop = {
      listWorkspaces: async () => ({ state: 'unavailable' }),
      dispatch: { list, stopAll } as unknown as DesktopRequestBridge,
    };
  });
  afterEach(() => {
    cleanup();
    delete window.vetaosDesktop;
    vi.useRealTimers();
  });

  it('is off without an engine, and says why', async () => {
    delete window.vetaosDesktop;
    await open();
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    expect(button().title).toMatch(/no link/);
    expect(document.getElementById('system-stop')).toHaveTextContent('No live engine: this window has no link to one.');
    expect(document.getElementById('system-stop')).toHaveTextContent('veta-stop');
    await hold(HOLD_MS * 2);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(pressAction('system.stopEverything')).toEqual({ ok: false, reason: expect.stringMatching(/no link/) });
  });

  it.each([
    ['is not reached', { state: 'unreachable' }],
    ['refuses', { state: 'denied' }],
    ['gives an old answer', { ...live([]), fetched_at: '2020-01-01T00:00:00.000Z' }],
  ])('is off when the engine %s', async (_name, reply) => {
    list.mockResolvedValue(reply);
    await open();
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    expect(document.getElementById('system-stop')!.dataset.state).not.toBe('live');
    expect(document.getElementById('system-limits')).toHaveTextContent('use not known');
    await hold(HOLD_MS * 2);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(stopAll).not.toHaveBeenCalled();
  });

  it('does nothing when it is clicked or let go early', async () => {
    await open();
    expect(button()).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button());
    await hold(HOLD_MS - 50);
    await wait(HOLD_MS);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(stopAll).not.toHaveBeenCalled();
  });

  it('lists what will stop after the hold, and stops only after the yes', async () => {
    await open();
    expect(document.getElementById('system-stop')).toHaveTextContent('Stops all requests: 2 now, 1 of them with runs.');
    list.mockImplementation(async (before: string | null) =>
      before ? live([row('req-0', 'checking', ['running'])]) : live([row('req-3', 'active', ['queued', 'running']), row('req-2', 'draft', [])], 'req-2'),
    );
    await hold(HOLD_MS);
    const dialog = screen.getByRole('alertdialog', { name: 'Stop everything' });
    // Read again at that moment, page by page, and the draft is left out.
    expect([...dialog.querySelectorAll<HTMLElement>('[data-request]')].map((item) => item.dataset.request)).toEqual(['req-3', 'req-0']);
    expect(dialog).toHaveTextContent('The list has 2 requests, 2 of them with runs.');
    expect(dialog).toHaveTextContent('claude · vetaos · runs: queued, running');
    expect(within(dialog).getByRole('button', { name: 'Keep running' })).toHaveFocus();
    expect(stopAll).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('system-stop-yes'));
    fireEvent.click(screen.getByTestId('system-stop-yes'));
    await wait(10);
    expect(stopAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('The engine accepted the stop. The list is read again.')).toBeInTheDocument();
  });

  it('never counts runs, because the engine only lists their states', async () => {
    // One `running` can be two runs or ten, and a waiting run takes no place.
    list.mockImplementation(async () => live([row('req-3', 'active', ['running'])]));
    await open();
    expect(document.getElementById('system-limits')).toHaveTextContent('use not known · 4');
    expect(document.getElementById('system-limits')).not.toHaveTextContent('of 4');
    await hold(HOLD_MS);
    expect(document.getElementById('panel-system')!.ownerDocument.body.textContent).not.toMatch(/\d+ (unfinished )?runs? /);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The list has 1 request, 1 of them with runs.');
  });

  it('says "at least" for both numbers while there are pages it did not read', async () => {
    let page = 0;
    list.mockImplementation(async () => live([row(`req-${(page += 1)}`, 'active', ['running'])], `req-${page}`));
    await open();
    expect(document.getElementById('system-stop')).toHaveTextContent('Stops all requests: at least 1 now, at least 1 of them with runs.');
    await hold(HOLD_MS);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The list has at least 20 requests, at least 20 of them with runs.');
  });

  it('does not call the engine idle when only the newest pages are finished', async () => {
    let page = 0;
    list.mockImplementation(async () => live([row(`req-${(page += 1)}`, 'draft', [])], `req-${page}`));
    await open();
    expect(document.getElementById('system-stop')).toHaveTextContent('Nothing unfinished among the newest requests.');
    await hold(HOLD_MS);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Older ones were not read, and this stops those too.');
  });

  it('ends the hold when the engine goes away in the middle of it', async () => {
    await open();
    // The next read of the list comes in the middle of the hold.
    await wait(14_500);
    list.mockResolvedValueOnce({ state: 'unreachable' });
    fireEvent.pointerDown(button(), { button: 0 });
    await wait(600);
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    // The engine would answer again, but the finger did not start a new hold.
    await wait(HOLD_MS * 2);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('is not live for ever when the engine never answers again', async () => {
    await open();
    expect(document.getElementById('system-stop')!.dataset.state).toBe('live');
    list.mockImplementation(() => new Promise(() => {}));
    await wait(31_000);
    expect(document.getElementById('system-stop')!.dataset.state).toBe('stale');
    expect(document.getElementById('system-stop')).toHaveTextContent(/STALE3\ds/);
    expect(button()).toHaveAttribute('aria-disabled', 'true');
  });

  const yes = () => screen.getByTestId('system-stop-yes');
  const named = () =>
    [...screen.getByRole('alertdialog').querySelectorAll<HTMLElement>('[data-request]')].map((item) => item.dataset.request);

  it('names its scope as everything, never as a count', async () => {
    await open();
    await hold(HOLD_MS);
    expect(yes()).toHaveTextContent(/^Stop all requests$/);
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'This stops every started request in this workspace, including any that start before the engine acts.',
    );
  });

  it.each([
    ['starts', [row('req-4', 'active', ['running']), row('req-3', 'active', ['running'])], ['req-4', 'req-3']],
    ['ends', [row('req-3', 'stopped', [])], []],
  ])('takes the yes back when a request %s, and gives it for the new list', async (_what, requests, after) => {
    list.mockImplementation(async () => live([row('req-3', 'active', ['running'])]));
    await open();
    await hold(HOLD_MS);
    expect(named()).toEqual(['req-3']);
    list.mockImplementation(async () => live(requests));
    act(() => yes().focus());
    await wait(15_000);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The requests changed since this list.');
    expect(yes()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Keep running' })).toHaveFocus();
    fireEvent.click(yes());
    expect(pressAction('system.stopConfirm')).toMatchObject({ ok: false });
    expect(stopAll).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Show the new list' }));
    await wait(10);
    expect(named()).toEqual(after);
    expect(screen.queryByRole('button', { name: 'Show the new list' })).toBeNull();
    fireEvent.click(yes());
    await wait(10);
    expect(stopAll).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['access is denied', async () => ({ state: 'denied' }), 'Access denied.'],
    ['the engine is lost', async () => ({ state: 'unreachable' }), 'Rig not reachable'],
    ['the engine goes silent', () => new Promise(() => {}), 'The engine has not answered since then.'],
  ])('closes the list when %s, and stops nothing', async (_what, answer, why) => {
    await open();
    await hold(HOLD_MS);
    list.mockImplementation(answer);
    await wait(31_000);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.getElementById('system-stop')).toHaveTextContent('The list was closed. Nothing was stopped.');
    expect(document.getElementById('system-stop')).toHaveTextContent(why);
    expect(button()).toHaveFocus();
    expect(pressAction('system.stopConfirm')).toMatchObject({ ok: false });
    // It does not come back by itself with the engine.
    list.mockImplementation(async () => live([row('req-3', 'active', ['running'])]));
    await wait(15_000);
    expect(button()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(stopAll).not.toHaveBeenCalled();
  });

  it('keeps the yes, the focus and a young list while the reads confirm it', async () => {
    await open();
    await hold(HOLD_MS);
    act(() => yes().focus());
    await wait(125_000);
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/List read (\d|1\d)s ago\./);
    expect(yes()).not.toHaveAttribute('aria-disabled');
    expect(yes()).toHaveFocus();
  });

  it('wants a new list after 30 seconds when the reads cannot confirm all of it', async () => {
    const pages = async (before: string | null) =>
      before ? live([row('req-1', 'active', ['running'])]) : live([row('req-3', 'active', ['running'])], 'req-3');
    list.mockImplementation(pages);
    await open();
    await hold(HOLD_MS);
    expect(yes()).not.toHaveAttribute('aria-disabled');
    await wait(31_000);
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/This list is too old\. Read 3\ds ago\./);
    fireEvent.click(yes());
    expect(stopAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Show the new list' }));
    await wait(10);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('List read 0s ago.');
    expect(yes()).not.toHaveAttribute('aria-disabled');
  });

  it('stays closed when the owner leaves while the new list is on its way', async () => {
    await open();
    await hold(HOLD_MS);
    list.mockImplementation(async () => live([row('req-9', 'active', ['running'])]));
    await wait(15_000);
    let answer: (reply: unknown) => void = () => {};
    list.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByRole('button', { name: 'Show the new list' }));
    expect(yes()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    answer(live([row('req-9', 'active', ['running'])]));
    await wait(10);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('reads, times and holds nothing while the tab is hidden, and reads at once after that', async () => {
    const hide = (hidden: boolean) =>
      act(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    try {
      await open();
      expect(list).toHaveBeenCalledTimes(1);
      fireEvent.pointerDown(button(), { button: 0 });
      hide(true);
      await wait(120_000);
      expect(list).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      hide(false);
      await wait(10);
      expect(list).toHaveBeenCalledTimes(2);
      expect(document.getElementById('system-stop')!.dataset.state).toBe('live');
    } finally {
      Reflect.deleteProperty(document, 'hidden');
    }
  });

  it('never says that it stopped when nobody knows', async () => {
    stopAll.mockRejectedValue(new Error('lost'));
    await open();
    await hold(HOLD_MS);
    fireEvent.click(screen.getByTestId('system-stop-yes'));
    await wait(10);
    expect(document.getElementById('system-stop')).toHaveTextContent('Nobody knows if it happened.');
  });

  it('works with the keys: hold Space, and Escape stops nothing', async () => {
    await open();
    act(() => button().focus());
    fireEvent.keyDown(button(), { key: ' ' });
    await wait(HOLD_MS + 10);
    const dialog = screen.getByRole('alertdialog');
    // The key is still down: it repeats on the button that has the focus now.
    expect(fireEvent.keyDown(document.activeElement!, { key: ' ', repeat: true })).toBe(false);
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.getElementById('panel-system')).toBeInTheDocument();
    expect(button()).toHaveFocus();
    expect(stopAll).not.toHaveBeenCalled();
  });

  it('opens nothing when the fresh list does not come', async () => {
    await open();
    list.mockResolvedValue({ state: 'unreachable' });
    await hold(HOLD_MS);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.getElementById('system-stop')).toHaveTextContent('Nothing was stopped.');
  });

  it('cannot be started by name: that only leads the owner to the button', async () => {
    await open();
    expect(listActions()).toEqual(
      expect.arrayContaining(['system.readEngine', 'system.stopCancel', 'system.stopConfirm', 'system.stopEverything']),
    );
    act(() => {
      expect(pressAction('system.stopEverything')).toEqual({ ok: true });
    });
    await wait(HOLD_MS * 2);
    expect(button()).toHaveFocus();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(pressAction('system.stopConfirm')).toEqual({ ok: false, reason: 'Hold Stop everything first.' });
    expect(stopAll).not.toHaveBeenCalled();
  });
});
