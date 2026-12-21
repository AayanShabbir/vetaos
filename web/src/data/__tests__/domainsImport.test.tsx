import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QuickLook, getQuickLookPrompt } from '../../components/QuickLook';
import { DomainsProvider, type DomainsState } from '../domainsStore';
import { buildSchoolBoardRows } from '../../shell/schoolBoard';
import type { SchoolDueItem } from '../school';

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
      { schoolDueItems: [row({ id: 'NEW-1' })], routineAnchors: null },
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
      { id: 123, course: 'CHEM-107', text: 'Numeric id', meta: 'x', done: false },
      { id: '', course: 'CHEM-107', text: 'Empty id', meta: 'x', done: false },
      { id: 'bad', course: 'CHEM-107', text: 'Bad done', meta: 'x', done: 'no' },
      { id: 'bad', course: 'CHEM-107', text: 'Bad offset', meta: 'x', done: false, dueOffset: 'soon' },
      { id: 'bad', course: 'CHEM-107', text: 'Bad date', meta: 'x', done: false, dueDate: 5 },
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
        schoolCourse: 'CHEM-107',
        schoolDueItems: [row({ id: 'VIA', text: 'Valid', dueOffset: 2, dueDate: '2026-12-04', origin: 'fixture' } as SchoolDueItem)],
        schoolBoardExtras: [],
        lifeTasks: [lifeRow('life-1', 'Task')],
        routineAnchors: [lifeRow('routine-1', 'Routine')],
        primalChecklist: [lifeRow('diet-1', 'Primal')],
      }),
    ).toEqual({ ok: true });
    const exported = api.exportSnapshot();
    expect(exported.schoolCourse).toBe('CHEM-107');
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
});

describe('QuickLook provenance prompts', () => {
  it('uses fixture prompts only for verified fixture origin', () => {
    const base = { id: 'sch-1', course: 'CHEM-107', text: 'Imported row', meta: 'user' };
    expect(getQuickLookPrompt(base)).not.toMatch(/^Review the reaction types/);
    expect(getQuickLookPrompt(base)).toContain('Imported row');
    expect(getQuickLookPrompt({ ...base, id: 'sch-7', origin: 'local' })).not.toMatch(
      /^Read the assigned texts/,
    );
    expect(getQuickLookPrompt({ ...base, origin: 'fixture' })).toMatch(/^Review the reaction types/);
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
            course: 'CHEM-107',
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
    expect(prompt!.textContent).not.toMatch(/^Review the reaction types/);
    expect(prompt!.textContent).not.toContain('INJECTED_PRIVATE_PROMPT');
    expect(prompt!.textContent).toContain('Imported collision');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
