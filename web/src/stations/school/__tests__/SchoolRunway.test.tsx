import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { DomainsProvider } from '../../../data/domainsStore';
import { SCHOOL_BOARD_EXTRAS } from '../../../data/school';
import { SchoolStationHost } from '../../../shell/schoolBoard';
import { StationProvider } from '../../../shell/useStation';
import { laterTasks, LETTER } from '../model';
import { SCHOOL_SAMPLE } from '../schoolSample';
import type { SchoolStationProps } from '../SchoolStation';

const NOW = new Date(2026, 11, 7, 8, 0);

function show(props: SchoolStationProps = { readState: 'local' }) {
  return render(
    <MemoryRouter initialEntries={['/school']}>
      <DomainsProvider>
        <StationProvider>
          <SchoolStationHost {...props} />
        </StationProvider>
      </DomainsProvider>
    </MemoryRouter>,
  );
}

const press = (name: string, arg?: string) => {
  let result;
  act(() => {
    result = pressAction(name, arg);
  });
  return result;
};

describe('School runway', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('marks every panel with drawn data as SAMPLE, and nothing as LIVE', () => {
    show();
    for (const id of ['school-runway', 'school-next', 'school-exam', 'school-dials']) {
      expect(screen.getByTestId(id), id).toHaveAttribute('data-state', 'sample');
    }
    expect(screen.getByTestId('school-source-panel')).toHaveAttribute('data-state', 'unknown');
    expect(document.querySelector('[data-state="live"]')).toBeNull();
    expect(screen.getByTestId('school-forecast')).toHaveTextContent(/of work, .* free/);
    expect(screen.getByTestId('school-next').querySelectorAll('ol > li')).toHaveLength(3);
    expect(screen.getByTestId('school-exam')).toHaveTextContent('4 of 8 topics covered');
  });

  it('shows not known, never zero, until something is read', () => {
    show({});
    const runway = screen.getByTestId('school-runway');
    expect(runway).toHaveAttribute('data-state', 'unknown');
    expect(runway).toHaveTextContent('Brightspace is not connected');
    expect(within(runway).getAllByText('not known').length).toBeGreaterThan(0);
    expect(runway).not.toHaveTextContent(/\b0(\.0)? ?h\b/);
  });

  it('shows the sample only when the owner asks, and puts it away again', () => {
    show({});
    expect(screen.queryByTestId('school-rows')).toBeNull();
    fireEvent.click(screen.getByTestId('school-show-sample'));
    expect(screen.getByTestId('school-station')).toHaveAttribute('data-station-state', 'local');
    expect(screen.getByTestId('school-rows-provenance')).toHaveTextContent('Rows: Example data');
    press('school.hideSample');
    expect(screen.queryByTestId('school-rows')).toBeNull();
  });

  it('does not offer the sample over a denied read', () => {
    show({ readState: 'denied' });
    expect(screen.queryByTestId('school-show-sample')).toBeNull();
    expect(press('school.showSample')).toEqual({ ok: false, reason: 'Access denied' });
    expect(screen.queryByTestId('school-rows')).toBeNull();
  });

  it.each([
    ['denied', 'Access denied'],
    ['unavailable', 'Nothing was read'],
    ['empty', 'Nothing was read'],
  ] as const)('starts and moves nothing by name while the screen is %s', (readState, reason) => {
    show({ readState });
    expect(press('school.lockFocus', 'sch-1')).toEqual({ ok: false, reason });
    expect(press('school.moveBlock', '0')).toEqual({ ok: false, reason });
    expect(press('school.restoreBlocks')).toEqual({ ok: false, reason });
    for (const name of ['askEndFocus', 'stayInFocus', 'endFocus', 'closeTask', 'hideSample']) {
      expect(press(`school.${name}`), name).toMatchObject({ ok: false });
    }
    expect(sessionStorage.getItem('vetaos.school.focus')).toBeNull();
  });

  it('gives a row of the owner no invented weight, hours or time', () => {
    show();
    act(() => {
      (window.__vetaDomains as { importSnapshot: (s: unknown) => void }).importSnapshot({
        schoolDueItems: [{ id: 'mine', course: 'ZZ-900', text: 'My task', meta: 'ZZ-900', done: false, dueOffset: 2 }],
      });
    });
    const row = screen.getByTestId('school-row-mine');
    expect(row).toHaveTextContent('weight not known');
    expect(row).not.toHaveTextContent(/\d\d:\d\d/);
    fireEvent.click(within(row).getByRole('button'));
    expect(screen.getByTestId('school-inspector')).toHaveTextContent('Work leftnot known');
    expect(pressAction('school.lockFocus', 'mine')).toEqual({
      ok: false,
      reason: 'No study block is planned for it',
    });
  });

  const importDue = (schoolDueItems: unknown[]) =>
    act(() => {
      (window.__vetaDomains as { importSnapshot: (s: unknown) => void }).importSnapshot({ schoolDueItems });
    });
  const mine = { course: 'ZZ-900', text: 'My task', meta: 'ZZ-900', done: false, dueOffset: 2 };

  it('never says that all lands on time while a task has unknown hours', () => {
    show();
    importDue([{ ...mine, id: 'mine' }]);
    const runway = screen.getByTestId('school-runway');
    const answer = within(runway).getByRole('figure', { name: 'Work that does not fit' });
    expect(answer).toHaveTextContent('not known');
    expect(answer).not.toHaveTextContent(/\d|clear/);
    expect(screen.getByTestId('school-forecast')).not.toHaveTextContent('Every dated task lands on time');
    expect(screen.getByTestId('school-uncounted')).toHaveTextContent('1 task is not counted');
    expect(screen.getByTestId('school-row-mine')).toHaveTextContent('hours not known');
  });

  it('keeps the sample exam and its topics away from a row of the owner with the same id', () => {
    show();
    importDue([{ ...mine, id: 'sch-6' }]);
    const exam = screen.getByTestId('school-exam');
    expect(exam).toHaveAttribute('data-state', 'unknown');
    expect(exam).toHaveTextContent('No exam with a date in the example rows');
    expect(exam).not.toHaveTextContent(/Kraken|My task|%/);
  });

  it('moves a block out of an hour the owner refuses, and undoes it', () => {
    show();
    const when = () => screen.getByTestId('school-next').querySelector('li')!.textContent!;
    const before = when();
    fireEvent.click(screen.getByTestId('school-skip-block'));
    expect(when()).not.toBe(before);
    expect(screen.getByTestId('school-next')).toHaveTextContent('1 block moved.');
    press('school.restoreBlocks');
    expect(when()).toBe(before);
  });

  it('locks focus on real minutes, asks before it ends, and counts them as worked', () => {
    show();
    fireEvent.click(screen.getByTestId('school-focus-start'));
    const focus = screen.getByTestId('school-focus');
    expect(focus).toHaveTextContent('running');
    expect(focus).toHaveTextContent('6 other tasks are out of sight');
    expect(screen.queryByTestId('school-rows')).toBeNull();
    const task = focus.querySelector('h2:not([title])')!.textContent!;
    act(() => {
      vi.advanceTimersByTime(15 * 60_000);
    });

    // Another tab does not let go of the lock without an answer.
    fireEvent.click(screen.getByTestId('school-tab-courses'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('15 of 60 min count as worked');
    expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByTestId('school-focus-end')).toHaveFocus();

    fireEvent.click(screen.getByTestId('school-focus-end'));
    fireEvent.click(screen.getByTestId('school-focus-confirm'));
    expect(screen.queryByTestId('school-focus')).toBeNull();
    fireEvent.click(within(screen.getByTestId('school-rows')).getByText(task));
    expect(screen.getByTestId('school-inspector')).toHaveTextContent('Work left0.8 h');
  });

  it('asks also when the end of the lock is pressed by name', () => {
    show();
    press('school.lockFocus', 'sch-4');
    const stored = sessionStorage.getItem('vetaos.school.focus');
    expect(press('school.endFocus')).toEqual({
      ok: false,
      reason: 'The block is not over, so it asks first',
    });
    expect(press('school.lockFocus', 'sch-1')).toEqual({ ok: false, reason: 'A focus lock is running' });
    expect(sessionStorage.getItem('vetaos.school.focus')).toBe(stored);
    expect(press('school.askEndFocus')).toEqual({ ok: true });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(press('school.endFocus')).toEqual({ ok: true });
    expect(screen.queryByTestId('school-focus')).toBeNull();
  });

  it('finishes a block that ran its full time in one press, and says what counts', () => {
    show();
    fireEvent.click(screen.getByTestId('school-focus-start'));
    act(() => {
      vi.advanceTimersByTime(61 * 60_000);
    });
    const focus = screen.getByTestId('school-focus');
    expect(focus).toHaveTextContent('block complete');
    expect(focus).toHaveTextContent('All 60 min count as worked.');
    fireEvent.click(screen.getByTestId('school-focus-end'));
    expect(screen.queryByTestId('school-focus')).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('vetaos.school.focus')!).worked).toEqual({ 'sch-4': 60 });
  });

  it('opens the tab that was pressed once the lock is ended, and forgets it after Stay', () => {
    show();
    fireEvent.click(screen.getByTestId('school-focus-start'));
    fireEvent.click(screen.getByTestId('school-tab-calendar'));
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    fireEvent.click(screen.getByTestId('school-focus-end'));
    fireEvent.click(screen.getByTestId('school-focus-confirm'));
    expect(screen.getByTestId('school-runway')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('school-focus-start'));
    fireEvent.click(screen.getByTestId('school-tab-calendar'));
    fireEvent.click(screen.getByTestId('school-focus-confirm'));
    expect(screen.getByTestId('school-calendar')).toBeInTheDocument();
  });

  it('leaves Escape to a dialog that lies over the screen', () => {
    show();
    fireEvent.click(screen.getByTestId('school-row-sch-6').querySelector('button')!);
    const dialog = document.body.appendChild(document.createElement('dialog'));
    const field = dialog.appendChild(document.createElement('input'));
    // fireEvent gives false when somebody prevented the default, which is what closes a dialog.
    expect(fireEvent.keyDown(field, { key: 'Escape' })).toBe(true);
    expect(screen.getByTestId('school-inspector')).toBeInTheDocument();
    dialog.remove();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('school-inspector')).toBeNull();
  });

  it('has no named actions in the copy that fades out', () => {
    show({ readState: 'local', isExiting: true });
    expect(listActions().filter((name) => name.startsWith('school.'))).toEqual([]);
  });

  it('locks focus only on a task of the board, never on later work or practice', () => {
    show();
    const { courses } = SCHOOL_SAMPLE;
    const others = [
      ...laterTasks(courses, NOW.getTime()).map((task) => task.id),
      ...SCHOOL_BOARD_EXTRAS.map((item) => item.id),
    ];
    expect(others.length).toBeGreaterThan(1);
    for (const id of others) {
      expect(press('school.lockFocus', id), id).toEqual({
        ok: false,
        reason: 'Focus locks on a task of the board only',
      });
    }
    expect(sessionStorage.getItem('vetaos.school.focus')).toBeNull();
  });

  it('keeps the lock when the screen is left and opened again, with ids and times only', () => {
    const { unmount } = show();
    fireEvent.click(screen.getByTestId('school-focus-start'));
    unmount();
    expect(sessionStorage.getItem('vetaos.school.focus')).toMatch(
      /^\{"lock":\{"taskId":"sch-\d","startedAt":\d+,"minutes":\d+\},"worked":\{\}\}$/,
    );
    show();
    expect(screen.getByTestId('school-focus')).toBeInTheDocument();
  });

  it('survives broken stored data', () => {
    sessionStorage.setItem('vetaos.school.focus', '{"lock":{"taskId":4},"worked":{"a":"x"}}');
    show();
    expect(screen.queryByTestId('school-focus')).toBeNull();
    expect(screen.getByTestId('school-rows')).toBeInTheDocument();
  });

  it('registers its buttons as named actions, and none of them submits', () => {
    const { unmount } = show();
    const names = listActions().filter((name) => name.startsWith('school.'));
    expect(names).toEqual([
      'school.askEndFocus',
      'school.closeTask',
      'school.endFocus',
      'school.hideSample',
      'school.lockFocus',
      'school.moveBlock',
      'school.openConnections',
      'school.restoreBlocks',
      'school.showSample',
      'school.stayInFocus',
    ]);
    expect(screen.queryByRole('button', { name: /submit|hand in/i })).toBeNull();
    unmount();
    expect(listActions().filter((name) => name.startsWith('school.'))).toEqual([]);
  });

  it('links to veta-lms for reading only when the shell gives an address', () => {
    const { unmount } = show();
    fireEvent.click(screen.getAllByTestId(/^school-row-/)[0]!.querySelector('button')!);
    expect(screen.queryByRole('link', { name: /veta-lms/ })).toBeNull();
    expect(screen.getByTestId('school-source-panel')).toHaveTextContent('veta-lms, no address set');
    unmount();
    show({ readState: 'local', readerHref: (id) => `/lms/${id}` });
    fireEvent.click(screen.getAllByTestId(/^school-row-/)[0]!.querySelector('button')!);
    expect(screen.getByRole('link', { name: /Read in veta-lms/ })).toHaveAttribute('href', '/lms/sch-3');
  });

  it('draws the week and the term as sample, with the store deciding what is done', () => {
    show();
    fireEvent.click(screen.getByTestId('menubar-word-calendar'));
    expect(screen.getByTestId('school-calendar')).toHaveAttribute('data-state', 'sample');
    expect(screen.getByTestId('school-calendar')).toHaveTextContent('Compass Room');
    fireEvent.click(screen.getByTestId('menubar-word-courses'));
    const term = screen.getByTestId('school-term');
    expect(term).toHaveTextContent('KITE-120 Kite building');
    expect(term).toHaveTextContent('26%');
    const api = window.__vetaDomains as unknown as {
      exportSnapshot: () => { schoolDueItems: Array<{ id: string; done: boolean }> };
      importSnapshot: (s: unknown) => void;
    };
    act(() => {
      api.importSnapshot({
        schoolDueItems: api
          .exportSnapshot()
          .schoolDueItems.map((item) => (item.id === 'sch-4' ? { ...item, done: true } : item)),
      });
    });
    expect(screen.getByTestId('school-term')).toHaveTextContent('28%');
  });

  it('sets no text size for a wide screen: a bigger screen never means bigger text', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const name of readdirSync(root).filter((file) => file.endsWith('.css'))) {
      // From a query for a wide screen to the bracket in the first column that closes it.
      const wide = readFileSync(join(root, name), 'utf8').match(/@media \(width >= [^]*?\n}/g) ?? [];
      expect(wide.join('\n'), name).not.toMatch(/--type-|font(-size)?:|line-height:/);
    }
  });

  describe('on a wide screen', () => {
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(2200);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });
    const texts = () => [...document.querySelectorAll('svg text')];

    it('cuts a name in the calendar at the letter width of every other screen', () => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1700);
      show();
      fireEvent.click(screen.getByTestId('school-tab-calendar'));
      // 14 days in 1648px: 97px of text in a column hold 13 letters of 7.25px, and 11 of a larger size.
      expect(texts().map((text) => text.textContent)).toContain('Harbour log 3');
    });

    it('draws no line through the names of later work', () => {
      show();
      const leaders = [...document.querySelectorAll('svg path')].flatMap((path) => {
        const [, x, to] = /^M([\d.]+) [\d.]+V([\d.]+)$/.exec(path.getAttribute('d') ?? '') ?? [];
        return x && to ? [{ x: Number(x), to: Number(to) }] : [];
      });
      const names = texts().filter((text) => /^.+ \w{3} \d+ \w{3} \d+%$/.test(text.textContent ?? ''));
      expect(names.length).toBeGreaterThan(2);
      for (const name of names) {
        const size = name.textContent!.length * LETTER;
        const at = Number(name.getAttribute('x'));
        const from = name.getAttribute('text-anchor') === 'end' ? at - size : at;
        const cut = leaders.filter(
          (line) => line.x > from && line.x < from + size && line.to > Number(name.getAttribute('y')) - 8,
        );
        expect(cut, name.textContent!).toEqual([]);
        // The title and one more piece, so that no outline is painted over a digit.
        expect(name.childNodes, name.textContent!).toHaveLength(2);
      }
    });

    it('writes the hours that are short beside the frame of the crunch, not on it', () => {
      show();
      const short = texts().find((text) => text.textContent?.endsWith('h short'))!;
      const frame = [...document.querySelectorAll('svg path')]
        .map((path) => /^M[\d.]+ [\d.]+V[\d.]+H([\d.]+)V/.exec(path.getAttribute('d') ?? '')?.[1])
        .find(Boolean);
      expect(Number(short.getAttribute('x'))).toBeGreaterThan(Number(frame));
    });
  });

  it('T20 hygiene for every School file: tokens only, no planet, no address', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const file of readdirSync(dir).filter((name) => /\.(css|tsx?)$/.test(name))) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(/https?:\/\//);
      expect(text, file).not.toMatch(/planet|solar|mars/i);
      expect(text, file).not.toMatch(/--hv-status-offline|--apple-red|tone: 'fail'/);
    }
  });
});
