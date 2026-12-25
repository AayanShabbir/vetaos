import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QuickLook, getQuickLookPrompt } from '../../components/QuickLook';
import { DomainsProvider, type DomainsState } from '../domainsStore';
import { buildSchoolBoardRows } from '../../shell/schoolBoard';
import {
  INITIAL_SCHOOL_DUE_ITEMS,
  SCHOOL_BOARD_EXTRAS,
  type SchoolDueItem,
} from '../school';

type ImportResult = { ok: boolean; error?: string };

interface DomainsApi {
  importSnapshot: (snapshot: unknown) => ImportResult;
  exportSnapshot: () => Partial<DomainsState>;
  getState: () => DomainsState;
}

function setup(): DomainsApi {
  render(
    <DomainsProvider>
      <div />
    </DomainsProvider>,
  );
  return window.__vetaDomains as unknown as DomainsApi;
}

function send(api: DomainsApi, snapshot: unknown): ImportResult {
  let result: ImportResult = { ok: true };
  act(() => {
    result = api.importSnapshot(snapshot);
  });
  return result;
}

const row = (patch: Partial<SchoolDueItem> = {}): SchoolDueItem => ({
  id: 'USER-1',
  course: 'ZZ-900',
  text: 'Keep me',
  meta: 'ZZ-900',
  done: false,
  ...patch,
});

const lifeRow = (id: string, text: string) => ({
  id,
  text,
  meta: 'Life',
  done: false,
});

const canonicalDue = (patch: Partial<SchoolDueItem> = {}): SchoolDueItem => ({
  ...INITIAL_SCHOOL_DUE_ITEMS[0]!,
  ...patch,
});

const canonicalExtra = (patch: Partial<SchoolDueItem> = {}): SchoolDueItem => ({
  ...SCHOOL_BOARD_EXTRAS[0]!,
  ...patch,
});

const withoutDone = (item: SchoolDueItem): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...item };
  delete copy.done;
  return copy;
};

describe('domains snapshot import validation', () => {
  it('rejects a mixed valid/invalid list atomically without dropping prior rows', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [row()],
        schoolBoardExtras: [row({ id: 'EXTRA-1', text: 'Extra keep' })],
      }),
    ).toEqual({ ok: true });
    const before = api.exportSnapshot();

    const result = send(api, {
        schoolDueItems: [
          row({ id: 'NEW-1', text: 'New row' }),
          null,
          row({ id: 'NEW-2', text: 'Another new row' }),
        ],
      });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/schoolDueItems/);
    expect(api.exportSnapshot()).toEqual(before);
    expect(api.getState().schoolDueItems.map((item) => item.id)).toEqual(['USER-1']);
    expect(api.getState().schoolDueItems.some((item) => item.id === 'NEW-1')).toBe(false);
  });

  it('rejects invalid unrelated top-level fields atomically and preserves valid parts of the same snapshot', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [row()],
        lifeTasks: [lifeRow('life-keep', 'Keep task')],
      }),
    ).toEqual({ ok: true });
    const before = api.exportSnapshot();

    const badSnapshots: Record<string, unknown>[] = [
      { schoolDueItems: [row({ id: 'NEW-1', text: 'Should not land' })], lifeTasks: 'junk-string' },
      { schoolDueItems: [row({ id: 'NEW-1' })], schoolCourse: 'bogus-course' },
      { schoolDueItems: [row({ id: 'NEW-1' })], selectedLifeDay: 'Xyz' },
      { schoolDueItems: [row({ id: 'NEW-1' })], primalChecklist: { a: 1 } },
      { schoolDueItems: [row({ id: 'NEW-1' })], routineAnchors: 5 },
      { schoolDueItems: [row({ id: 'NEW-1' })], schoolBoardExtras: 'not-an-array' },
    ];

    for (const snapshot of badSnapshots) {
      const result = send(api, snapshot);
      expect(result.ok).toBe(false);
      expect(typeof result.error).toBe('string');
      expect(api.exportSnapshot()).toEqual(before);
    }
    expect(api.getState().lifeTasks.map((item) => item.id)).toEqual(['life-keep']);
    expect(api.getState().schoolDueItems.map((item) => item.id)).toEqual(['USER-1']);
  });

  it('rejects malformed row shapes in every list and keeps prior state', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [row()],
        schoolBoardExtras: [row({ id: 'EXTRA-1' })],
        lifeTasks: [lifeRow('life-1', 'Keep task')],
        routineAnchors: [lifeRow('routine-keep', 'Keep routine')],
        primalChecklist: [lifeRow('diet-keep', 'Keep primal')],
      }),
    ).toEqual({ ok: true });
    const before = api.exportSnapshot();

    const malformedRows: unknown[] = [
      null,
      'text',
      5,
      [],
      { id: 'shape-1' },
      { id: 123, course: 'TIDE-101', text: 'Numeric id', meta: 'x', done: false },
      { id: 'bad', course: 'TIDE-101', text: 'Bad done', meta: 'x', done: 'no' },
      { id: 'bad', course: 'TIDE-101', text: 'Bad offset', meta: 'x', done: false, dueOffset: 'soon' },
      { id: 'bad', course: 'TIDE-101', text: 'Bad date', meta: 'x', done: false, dueDate: 5 },
    ];

    for (const malformed of malformedRows) {
      const result = send(api, { schoolDueItems: [row({ id: 'NEW-1' }), malformed] });
      expect(result.ok).toBe(false);
      expect(api.exportSnapshot()).toEqual(before);
    }

    const badLists: Record<string, unknown>[] = [
      { schoolBoardExtras: [row({ id: 'NEW-1' }), { id: 'minimal', done: false }] },
      { lifeTasks: [lifeRow('life-new', 'New'), { id: 'partial', text: 'Missing fields' }] },
      { routineAnchors: [lifeRow('routine-new', 'New'), { id: 4, text: 'Numeric id', meta: 'm', done: false }] },
      { primalChecklist: [lifeRow('primal-new', 'New'), { id: 'bad', text: 'x', done: true }] },
    ];
    for (const snapshot of badLists) {
      const result = send(api, snapshot);
      expect(result.ok).toBe(false);
      expect(api.exportSnapshot()).toEqual(before);
    }
  });

  it('rejects duplicate ids in checklist lists and keeps prior rows intact', () => {
    const api = setup();
    send(api, {
      lifeTasks: [lifeRow('life-keep', 'Keep task')],
      routineAnchors: [lifeRow('routine-keep', 'Keep routine')],
      primalChecklist: [lifeRow('primal-keep', 'Keep primal')],
    });
    const before = api.exportSnapshot();

    for (const snapshot of [
      { lifeTasks: [lifeRow('DUP', 'A'), lifeRow('DUP', 'B')] },
      { routineAnchors: [lifeRow('DUP', 'A'), lifeRow('DUP', 'B')] },
      { primalChecklist: [lifeRow('DUP', 'A'), lifeRow('DUP', 'B')] },
    ]) {
      const result = send(api, snapshot);
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/duplicates id/);
      expect(api.exportSnapshot()).toEqual(before);
    }
  });

  it('keeps imported duplicate school ids unique across both board lists', () => {
    const api = setup();
    const result = send(api, {
        schoolDueItems: [row({ id: 'DUP', text: 'Due A' }), row({ id: 'DUP', text: 'Due B' })],
        schoolBoardExtras: [row({ id: 'DUP', text: 'Extra A' })],
      });
    expect(result.ok).toBe(true);
    const state = api.getState();
    const ids = [...state.schoolDueItems, ...state.schoolBoardExtras].map((item) => item.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });

  it('returns a clear failure without leaking private snapshot content', () => {
    const api = setup();
    const result = send(api, {
        schoolDueItems: [
          {
            id: 'PRIVATE_ID_999',
            course: 'PRIVATE_COURSE_999',
            text: 'PRIVATE_SECRET_TEXT_999',
            meta: 'PRIVATE_META_999',
            done: 'PRIVATE_DONE_999',
          },
        ],
      });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/schoolDueItems\[0\]/);
    expect(result.error).not.toContain('PRIVATE_');
  });

  it('accepts valid snapshots and empty arrays, and round-trips exports', () => {
    const api = setup();
    expect(
      send(api, {
        selectedLifeDay: 'Fri',
        schoolCourse: 'TIDE-101',
        schoolDueItems: [row({ id: 'VIA', text: 'Valid', dueOffset: 2, dueDate: '2026-12-04', origin: 'fixture' } as SchoolDueItem)],
        schoolBoardExtras: [],
        lifeTasks: [lifeRow('life-1', 'Task')],
        routineAnchors: [lifeRow('routine-1', 'Routine')],
        primalChecklist: [lifeRow('diet-1', 'Primal')],
      }),
    ).toEqual({ ok: true });
    const exported = api.exportSnapshot();
    expect(exported.schoolCourse).toBe('TIDE-101');
    expect(exported.selectedLifeDay).toBe('Fri');
    expect(exported.schoolBoardExtras).toEqual([]);
    const due = api.getState().schoolDueItems[0]!;
    expect(due.origin).toBeUndefined();
    expect(due.dueDate).toBe('2026-12-04');

    expect(send(api, exported)).toEqual({ ok: true });
    expect(api.exportSnapshot()).toEqual(exported);
  });

  it('rejects non-object snapshots while keeping prior state', () => {
    const api = setup();
    send(api, { schoolDueItems: [row()] });
    const before = api.exportSnapshot();
    for (const bad of [null, undefined, 'snapshot', 5, [], true]) {
      const result = send(api, bad);
      expect(result.ok).toBe(false);
      expect(api.exportSnapshot()).toEqual(before);
    }
  });

  it('rejects sparse arrays in every list atomically without holes or throws', () => {
    const api = setup();
    send(api, {
      schoolDueItems: [row()],
      schoolBoardExtras: [row({ id: 'EXTRA-1' })],
      lifeTasks: [lifeRow('life-1', 'Keep task')],
      routineAnchors: [lifeRow('routine-keep', 'Keep routine')],
      primalChecklist: [lifeRow('diet-keep', 'Keep primal')],
    });
    const before = api.exportSnapshot();

    const sparse = (value: unknown) => {
      const array: unknown[] = [];
      array[1] = value;
      return array;
    };
    const cases: Record<string, unknown>[] = [
      { schoolDueItems: sparse(row({ id: 'SP-1' })) },
      { schoolBoardExtras: sparse(row({ id: 'SP-2' })) },
      { lifeTasks: sparse(lifeRow('SP-3', 'Sparse')) },
      { routineAnchors: sparse(lifeRow('SP-4', 'Sparse')) },
      { primalChecklist: sparse(lifeRow('SP-5', 'Sparse')) },
    ];
    for (const snapshot of cases) {
      const field = Object.keys(snapshot)[0]!;
      const result = send(api, snapshot);
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(new RegExp(`${field}\\[0\\]`));
      expect(api.exportSnapshot()).toEqual(before);
      for (const list of [
        api.getState().schoolDueItems,
        api.getState().schoolBoardExtras,
        api.getState().lifeTasks,
        api.getState().routineAnchors,
        api.getState().primalChecklist,
      ]) {
        expect(Object.keys(list)).toHaveLength(list.length);
        expect(() => {
          for (const item of list) void item.id;
        }).not.toThrow();
      }
    }
  });

  it('treats null top-level fields as unchanged legacy values', () => {
    const api = setup();
    send(api, {
      selectedLifeDay: 'Fri',
      schoolCourse: 'TIDE-101',
      schoolDueItems: [row()],
      schoolBoardExtras: [row({ id: 'EXTRA-1' })],
      lifeTasks: [lifeRow('life-1', 'Keep task')],
      routineAnchors: [lifeRow('routine-1', 'Keep routine')],
      primalChecklist: [lifeRow('diet-1', 'Keep primal')],
    });
    const before = api.exportSnapshot();

    expect(
      send(api, {
        selectedLifeDay: null,
        schoolCourse: null,
        schoolDueItems: null,
        schoolBoardExtras: null,
        lifeTasks: null,
        routineAnchors: null,
        primalChecklist: null,
      }),
    ).toEqual({ ok: true });
    expect(api.exportSnapshot()).toEqual(before);

    expect(send(api, { lifeTasks: null, schoolDueItems: [row({ id: 'NM-1' })] })).toEqual({ ok: true });
    expect(api.getState().schoolDueItems.map((item) => item.id)).toEqual(['NM-1']);
    expect(api.getState().lifeTasks.map((item) => item.id)).toEqual(['life-1']);

    expect(send(api, { selectedLifeDay: null, lifeTasks: [lifeRow('NM2', 'x')] })).toEqual({ ok: true });
    expect(api.getState().selectedLifeDay).toBe('Fri');
    expect(api.getState().lifeTasks.map((item) => item.id)).toEqual(['NM2']);

    expect(send(api, { schoolCourse: null, schoolDueItems: [row({ id: 'NC' })] })).toEqual({ ok: true });
    expect(api.getState().schoolCourse).toBe('TIDE-101');
    expect(api.getState().schoolDueItems.map((item) => item.id)).toEqual(['NC']);
  });

  it('assigns legacy school items with a missing or empty id', () => {
    const api = setup();
    const result = send(api, {
      schoolDueItems: [
        { course: 'TIDE-101', text: 'No id', meta: 'm', done: false },
        { id: '', course: 'TIDE-101', text: 'Empty id', meta: 'm', done: false },
      ],
    });
    expect(result).toEqual({ ok: true });
    const items = api.getState().schoolDueItems;
    expect(items.map((item) => item.text)).toEqual(['No id', 'Empty id']);
    expect(items.every((item) => item.id.length > 0)).toBe(true);
    expect(new Set(items.map((item) => item.id)).size).toBe(2);
  });

  it('defaults an absent done flag to false for legacy rows', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [{ id: 'q', course: 'TIDE-101', text: 'No done', meta: 'm' }],
        lifeTasks: [{ id: 'life-q', text: 'No done', meta: 'Life' }],
      }),
    ).toEqual({ ok: true });
    expect(api.getState().schoolDueItems[0]!.done).toBe(false);
    expect(api.getState().lifeTasks[0]!.done).toBe(false);
  });

  it('rejects unsupported item and top-level fields instead of dropping them', () => {
    const api = setup();
    send(api, { schoolDueItems: [row()] });
    const before = api.exportSnapshot();

    const bodies: Record<string, unknown>[] = [
      { schoolDueItems: [row({ id: 'EX', url: 'kept-extra' } as unknown as SchoolDueItem)] },
      { schoolBoardExtras: [row({ id: 'EX2', url: 'kept-extra' } as unknown as SchoolDueItem)] },
      { lifeTasks: [{ ...lifeRow('EF', 't'), notes: 'keep-me' }] },
      { routineAnchors: [{ ...lifeRow('RA', 't'), notes: 'keep-me' }] },
      { primalChecklist: [{ ...lifeRow('PC', 't'), extra: 1 }] },
      { futureField: { x: 1 }, lifeTasks: [lifeRow('FF', 'x')] },
    ];
    for (const snapshot of bodies) {
      const result = send(api, snapshot);
      expect(result.ok).toBe(false);
      expect(typeof result.error).toBe('string');
      expect(api.exportSnapshot()).toEqual(before);
    }
  });
});

describe('domains snapshot import provenance and id validation', () => {
  const mount = () => {
    const view = render(
      <DomainsProvider>
        <div />
      </DomainsProvider>,
    );
    return { api: window.__vetaDomains as unknown as DomainsApi, unmount: view.unmount };
  };

  it('round-trips fresh default fixtures with provenance, board labels, and shipped QuickLook prompts', () => {
    const { api, unmount } = mount();
    const exported = api.exportSnapshot();
    expect(exported.schoolDueItems!.every((item) => item.origin === 'fixture')).toBe(true);
    expect(exported.schoolBoardExtras!.every((item) => item.origin === 'fixture')).toBe(true);
    const serialized = JSON.parse(JSON.stringify(exported)) as Partial<DomainsState>;
    unmount();

    const next = mount().api;
    expect(send(next, serialized)).toEqual({ ok: true });
    expect(next.exportSnapshot()).toEqual(exported);

    const state = next.getState();
    const due = state.schoolDueItems.find((item) => item.id === 'sch-1')!;
    expect(due.origin).toBe('fixture');
    expect(state.schoolBoardExtras.find((item) => item.id === 'sch-8')!.origin).toBe('fixture');
    expect(
      buildSchoolBoardRows(state.schoolDueItems).find((item) => item.id === 'sch-1')!.provenance,
    ).toBe('example');
    expect(getQuickLookPrompt(due)).toMatch(/^Copy the times of high and low water/);

    render(<QuickLook item={due} onClose={() => {}} />);
    const prompt = document.querySelector('.school-ql-prompt');
    expect(prompt?.textContent).toMatch(/^Copy the times of high and low water/);
  });

  it('preserves toggled fixture rows and strips forged, mutated, prompt-injected, and wrong-list claims', () => {
    const cases: Array<{
      name: string;
      snapshot: Record<string, unknown>;
      list: 'schoolDueItems' | 'schoolBoardExtras';
      expectFixture: boolean;
    }> = [
      {
        name: 'toggled due',
        snapshot: { schoolDueItems: [canonicalDue({ done: true })] },
        list: 'schoolDueItems',
        expectFixture: true,
      },
      {
        name: 'toggled extra',
        snapshot: { schoolBoardExtras: [canonicalExtra({ done: false })] },
        list: 'schoolBoardExtras',
        expectFixture: true,
      },
      {
        name: 'absent done',
        snapshot: { schoolDueItems: [withoutDone(canonicalDue())] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'renamed id',
        snapshot: { schoolDueItems: [canonicalDue({ id: 'sch-999' })] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'changed text',
        snapshot: { schoolDueItems: [canonicalDue({ text: 'Changed' })] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'changed meta',
        snapshot: { schoolDueItems: [canonicalDue({ meta: 'Changed' })] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'changed course',
        snapshot: { schoolDueItems: [canonicalDue({ course: 'ZZ-900' })] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'changed offset',
        snapshot: { schoolDueItems: [canonicalDue({ dueOffset: 99 })] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'changed date',
        snapshot: { schoolDueItems: [canonicalDue({ dueDate: '2026-01-01' })] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'supplied prompt',
        snapshot: { schoolDueItems: [{ ...canonicalDue(), prompt: 'INJECTED' }] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'local origin',
        snapshot: { schoolDueItems: [canonicalDue({ origin: 'local' })] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
      {
        name: 'wrong list due row',
        snapshot: { schoolBoardExtras: [canonicalDue()] },
        list: 'schoolBoardExtras',
        expectFixture: false,
      },
      {
        name: 'wrong list extra row',
        snapshot: { schoolDueItems: [canonicalExtra()] },
        list: 'schoolDueItems',
        expectFixture: false,
      },
    ];

    for (const testCase of cases) {
      const { api, unmount } = mount();
      expect(send(api, testCase.snapshot), testCase.name).toEqual({ ok: true });
      const imported = api.getState()[testCase.list][0]!;
      expect(imported.origin, testCase.name).toBe(testCase.expectFixture ? 'fixture' : undefined);
      expect((imported as unknown as { prompt?: string }).prompt, testCase.name).toBeUndefined();
      unmount();
    }
  });

  it('uses local labels and generic QuickLook prompts for injected and mutated fixture rows', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [
          { ...canonicalDue(), prompt: 'INJECTED_PRIVATE_PROMPT' },
          canonicalDue({ id: 'sch-2', text: 'CHANGED TEXT' }),
        ],
      }),
    ).toEqual({ ok: true });
    const [injected, mutated] = api.getState().schoolDueItems;
    expect(injected!.origin).toBeUndefined();
    expect((injected as unknown as { prompt?: string }).prompt).toBeUndefined();
    expect(mutated!.origin).toBeUndefined();
    expect(buildSchoolBoardRows(api.getState().schoolDueItems).map((item) => item.provenance)).toEqual([
      'local',
      'local',
    ]);

    render(<QuickLook item={injected!} onClose={() => {}} />);
    const prompt = document.querySelector('.school-ql-prompt');
    expect(prompt).not.toBeNull();
    expect(prompt!.textContent).not.toContain('INJECTED_PRIVATE_PROMPT');
    expect(prompt!.textContent).not.toMatch(/^Copy the times of high and low water/);
    expect(prompt!.textContent).toMatch(/^Review the course material for Harbour log 3/);
  });

  it('never grants fixture provenance to renamed or generated school rows', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [
          canonicalDue(),
          canonicalDue(),
          { course: 'TIDE-101', text: 'Generated id', meta: 'm', done: false },
        ],
      }),
    ).toEqual({ ok: true });
    const items = api.getState().schoolDueItems;
    expect(items[0]!.id).toBe('sch-1');
    expect(items[0]!.origin).toBe('fixture');
    expect(items[1]!.id).not.toBe('sch-1');
    expect(items[1]!.origin).toBeUndefined();
    expect(items[2]!.id).toMatch(/^sch-imp-/);
    expect(items[2]!.origin).toBeUndefined();
  });

  it('strips fixture provenance when a canonical id collides with another row or list', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [canonicalDue({ text: 'Ambiguous' }), canonicalDue()],
      }),
    ).toEqual({ ok: true });
    const ambiguous = api.getState().schoolDueItems;
    expect(ambiguous.every((item) => item.origin === undefined)).toBe(true);
    expect(new Set(ambiguous.map((item) => item.id)).size).toBe(2);

    const cross = mount().api;
    expect(
      send(cross, {
        schoolDueItems: [row({ id: 'sch-8', text: 'Collides with extra fixture' })],
        schoolBoardExtras: [canonicalExtra()],
      }),
    ).toEqual({ ok: true });
    const state = cross.getState();
    expect(state.schoolDueItems[0]!.id).toBe('sch-8');
    expect(state.schoolDueItems[0]!.origin).toBeUndefined();
    expect(state.schoolBoardExtras[0]!.id).not.toBe('sch-8');
    expect(state.schoolBoardExtras[0]!.origin).toBeUndefined();
  });

  it('renames a school id that collides with an untouched list', () => {
    const api = setup();
    expect(send(api, { schoolDueItems: [row({ id: 'sch-8', text: 'Collides' })] })).toEqual({
      ok: true,
    });
    const due = api.getState().schoolDueItems[0]!;
    expect(due.id).toMatch(/^sch-imp-/);
    expect(due.origin).toBeUndefined();
    expect(api.getState().schoolBoardExtras.some((item) => item.id === 'sch-8')).toBe(true);
  });

  it('rejects malformed row ids in all five lists atomically on mixed payloads', () => {
    const api = setup();
    send(api, {
      selectedLifeDay: 'Tue',
      schoolCourse: 'all',
      schoolDueItems: [row()],
      schoolBoardExtras: [row({ id: 'EXTRA-1', text: 'Extra keep' })],
      lifeTasks: [lifeRow('life-1', 'Keep task')],
      routineAnchors: [lifeRow('routine-keep', 'Keep routine')],
      primalChecklist: [lifeRow('diet-keep', 'Keep primal')],
    });
    const before = api.exportSnapshot();
    const badIds: unknown[] = [
      '   ',
      ' padded ',
      'null',
      'bad\u0000id',
      'bad\tid',
      'bad\nid',
      'PRIVATE_SECRET_ID_999 ',
      5,
      null,
    ];
    const lists = [
      'schoolDueItems',
      'schoolBoardExtras',
      'lifeTasks',
      'routineAnchors',
      'primalChecklist',
    ] as const;

    for (const list of lists) {
      for (const id of badIds) {
        const badRow =
          list === 'schoolDueItems' || list === 'schoolBoardExtras'
            ? row({ id: id as string })
            : lifeRow(id as string, 'Bad');
        const snapshot: Record<string, unknown> = {
          selectedLifeDay: 'Fri',
          schoolCourse: 'TIDE-101',
          schoolDueItems: [row({ id: 'MIX-DUE', text: 'New due' })],
          schoolBoardExtras: [row({ id: 'MIX-EXTRA', text: 'New extra' })],
          lifeTasks: [lifeRow('MIX-LIFE', 'New life')],
          routineAnchors: [lifeRow('MIX-ROUTINE', 'New routine')],
          primalChecklist: [lifeRow('MIX-PRIMAL', 'New primal')],
        };
        (snapshot[list] as unknown[]).push(badRow);

        const result = send(api, snapshot);
        expect(result.ok, `${list} ${String(id)}`).toBe(false);
        expect(result.error, `${list} ${String(id)}`).toContain(`${list}[1]`);
        expect(result.error).not.toContain('PRIVATE_');
        expect(api.exportSnapshot()).toEqual(before);
      }
    }
  });

  it('accepts meaningful opaque row ids including Unicode and internal spaces', () => {
    const api = setup();
    expect(
      send(api, {
        schoolDueItems: [row({ id: 'sch-é-漢字-1' })],
        schoolBoardExtras: [row({ id: 'extra id with spaces' })],
        lifeTasks: [lifeRow('жизнь-任务-1', 'Unicode')],
        routineAnchors: [lifeRow('r-é', 'Unicode')],
        primalChecklist: [lifeRow('p-✓', 'Unicode')],
      }),
    ).toEqual({ ok: true });
    expect(api.getState().schoolDueItems[0]!.id).toBe('sch-é-漢字-1');
    expect(api.getState().schoolBoardExtras[0]!.id).toBe('extra id with spaces');
    expect(api.getState().lifeTasks[0]!.id).toBe('жизнь-任务-1');
    expect(api.getState().routineAnchors[0]!.id).toBe('r-é');
    expect(api.getState().primalChecklist[0]!.id).toBe('p-✓');
  });
});

describe('QuickLook provenance prompts', () => {
  it('uses fixture prompts only for verified fixture origin', () => {
    const base = { id: 'sch-1', course: 'TIDE-101', text: 'Imported row', meta: 'user' };
    expect(getQuickLookPrompt(base)).not.toMatch(/^Copy the times of high and low water/);
    expect(getQuickLookPrompt(base)).toContain('Imported row');
    expect(getQuickLookPrompt({ ...base, id: 'sch-7', origin: 'local' })).not.toMatch(
      /^Read the dragon chapter/,
    );
    expect(getQuickLookPrompt({ ...base, origin: 'fixture' })).toMatch(/^Copy the times of high and low water/);
  });

  it('never shows fixture prompts for an imported row colliding with a fixture id', () => {
    render(
      <DomainsProvider>
        <div />
      </DomainsProvider>,
    );
    const api = window.__vetaDomains as unknown as DomainsApi;
    act(() =>
      api.importSnapshot({
        schoolDueItems: [
          {
            id: 'sch-1',
            course: 'TIDE-101',
            text: 'Imported collision',
            meta: 'user',
            done: false,
            origin: 'fixture',
            prompt: 'INJECTED_PRIVATE_PROMPT',
          },
        ],
      }),
    );
    const imported = api.getState().schoolDueItems[0]!;
    expect(imported.origin).toBeUndefined();
    expect((imported as unknown as { prompt?: string }).prompt).toBeUndefined();
    expect(buildSchoolBoardRows(api.getState().schoolDueItems)[0]!.provenance).toBe('local');

    render(<QuickLook item={imported} onClose={() => {}} />);
    const prompt = document.querySelector('.school-ql-prompt');
    expect(prompt).not.toBeNull();
    expect(prompt!.textContent).not.toMatch(/^Copy the times of high and low water/);
    expect(prompt!.textContent).not.toContain('INJECTED_PRIVATE_PROMPT');
    expect(prompt!.textContent).toContain('Imported collision');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
