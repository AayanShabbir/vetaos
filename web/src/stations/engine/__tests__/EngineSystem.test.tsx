import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import type { DesktopRequestBridge } from '../../../requests/requestAdapter';
import { HOLD_MS } from '../system/StopEverything';
import { defaultsKey, MACHINE_INFO } from '../system/systemData';
import { agoText, episodes, episodeText, MACHINE_RECORDS, STEPS, verdictOf } from '../system/systemSample';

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

  it('shows the Rig settings and the rebuilt cards without fake metrics', () => {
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
    expect(limits).toHaveTextContent('MAX_WORKING = 4');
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
    expect(document.getElementById('system-limits')).toHaveTextContent('MAX_LIST_LIMIT = 200');
    expect(document.getElementById('system-security-posture')).toHaveTextContent('VETAOS_ENGINE_SESSION_TOKEN');
    expect(document.getElementById('system-mcp-hooks')).toHaveTextContent('on this machine');
    expect(document.getElementById('system-default-harness-claude')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('panel-system')).toHaveTextContent('Mac machine · Local snapshot · Example data');

    fireEvent.click(document.getElementById('system-machine-cloud')!);
    expect(document.getElementById('system-rig')).toHaveTextContent('Provider-hosted harnesses');
    expect(document.getElementById('system-limits')).toHaveTextContent('1 <= max_runs <= 20');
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
      live([row('req-3', 'active', ['running', 'queued']), row('req-2', 'draft', []), row('req-1', 'needs_owner', [])]),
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
    expect(document.getElementById('system-limits')).toHaveTextContent('1 of 4');
    list.mockImplementation(async (before: string | null) =>
      before ? live([row('req-0', 'checking', ['running'])]) : live([row('req-3', 'active', ['running', 'queued']), row('req-2', 'draft', [])], 'req-2'),
    );
    await hold(HOLD_MS);
    const dialog = screen.getByRole('alertdialog', { name: 'Stop everything' });
    // Read again at that moment, page by page, and the draft is left out.
    expect([...dialog.querySelectorAll<HTMLElement>('[data-request]')].map((item) => item.dataset.request)).toEqual(['req-3', 'req-0']);
    expect(dialog).toHaveTextContent('This stops 2 requests with 3 unfinished runs.');
    expect(within(dialog).getByRole('button', { name: 'Keep running' })).toHaveFocus();
    expect(stopAll).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('system-stop-yes'));
    fireEvent.click(screen.getByTestId('system-stop-yes'));
    await wait(10);
    expect(stopAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('The engine accepted the stop. The list is read again.')).toBeInTheDocument();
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
