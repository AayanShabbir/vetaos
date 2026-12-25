import { beforeEach, describe, expect, it } from 'vitest';
import type { SourceState } from '../../../components/deck';
import type { Ask, Reader } from '../../inbox/asks';
import {
  changesSince,
  isPartial,
  loadVisit,
  nextVisit,
  readLook,
  saveVisit,
  type Fact,
  type Look,
  type Visit,
} from '../visit';

const KEY = 'vetaos.brief.lastVisit';
const fact = (id: string, state: string): Fact => ({
  id,
  state,
  module: 'Engine',
  title: `Secret title of ${id}`,
  source: 'sample',
  place: { path: '/' },
});
/** 'task:a open' and so on: the tasks were read. */
const look = (...items: string[]): Look => ({
  facts: items.map((item) => fact(item.split(' ')[0]!, item.slice(item.indexOf(' ') + 1))),
  read: new Set(['task']),
  times: new Map(),
});
const last: Visit = {
  at: '2026-12-24T22:00:00.000Z',
  facts: { 'task:a': 'open', 'task:b': 'open', 'pull:x': 'running' },
};

beforeEach(() => window.localStorage.clear());

describe('changesSince', () => {
  it('finds moved and new things, and puts what waits for the owner first', () => {
    const { list } = changesSince(last, look('task:a done', 'task:b open', 'task:c needs you'));
    expect(list.map(({ id, from, to }) => [id, from, to])).toEqual([
      ['task:c', null, 'needs you'],
      ['task:a', 'open', 'done'],
    ]);
  });

  it('counts what is gone, but not when its module did not answer', () => {
    expect(changesSince(last, look('task:a open')).gone).toBe(1);
  });

  it('counts what is gone when its module answered with an empty list', () => {
    expect(changesSince(last, { ...look(), facts: [] })).toEqual({
      list: [],
      gone: 2,
    });
  });
});

describe('readLook', () => {
  const reader = (id: string, asks: number | null, partial?: boolean) =>
    ({ id, asks, partial, source: { state: 'sample', asOf: null } }) as unknown as Reader;
  const read = (readers: Reader[], list: [] | null) =>
    readLook({
      inbox: { asks: [], readers, source: { state: 'live', asOf: null } },
      tasks: list,
      pulls: list,
      pullSource: { state: 'sample', asOf: null },
      school: list,
      life: list,
    });

  it('tells an empty answer from no answer', () => {
    const full = ['requests', 'plan', 'fleet', 'veta'].map((id) => reader(id, 0));
    expect(isPartial(read(full, []), last)).toBe(false);
    expect([...read([reader('requests', 0), reader('veta', null)], null).read]).toEqual([
      'request',
    ]);
    // The rest of a long list was not seen, so nothing in it is gone.
    expect(read([reader('requests', 3, true)], null).read.size).toBe(0);
  });
});

describe('a copy that is older than the last visit', () => {
  const visit: Visit = {
    at: '2026-12-25T11:00:00.000Z',
    facts: { 'request:r-1': 'needs you', 'pull:one/A#7': 'ready' },
  };
  const NOW = Date.parse('2026-12-25T12:00:00Z');
  const read = (asOf: string | null, asks: string[] = [], state: SourceState = 'stale') => {
    const source = { state, asOf };
    return readLook({
      inbox: {
        asks: asks.map((id) => ({ id, origin: 'Requests', title: id, state }) as unknown as Ask),
        readers: [{ id: 'requests', asks: asks.length, source } as unknown as Reader],
        source,
      },
      tasks: null,
      pulls: [],
      pullSource: source,
      school: null,
      life: null,
    });
  };

  it.each(['2026-12-24T08:00:00Z', visit.at, null])(
    'read at %s, proves nothing gone and replaces nothing',
    (asOf) => {
      const look = read(asOf);
      expect(changesSince(visit, look)).toEqual({ list: [], gone: 0 });
      expect(nextVisit(NOW, look, visit).facts).toEqual(visit.facts);
      expect(isPartial(look, visit)).toBe(true);
    },
  );

  it('does not bring back what was answered after it', () => {
    const look = read('2026-12-24T08:00:00Z', ['request:r-0']);
    expect(changesSince(visit, look).list).toEqual([]);
    expect(nextVisit(NOW, look, visit).facts).toEqual(visit.facts);
  });

  it.each(['live', 'stale'] as const)('but a %s copy from after the visit does count', (state) => {
    const look = read('2026-12-25T11:30:00Z', ['request:r-2'], state);
    const { list, gone } = changesSince(visit, look);
    expect(list.map((change) => change.id)).toEqual(['request:r-2']);
    expect(gone).toBe(2);
    expect(nextVisit(NOW, look, visit).facts).toEqual({ 'request:r-2': 'needs you' });
  });
});

describe('the stored visit', () => {
  it('reads the word that earlier versions saved as the same state', () => {
    const saved = { at: last.at, facts: { 'task:a': 'waits for you' } };
    window.localStorage.setItem(KEY, JSON.stringify(saved));
    expect(changesSince(loadVisit()!, look('task:a needs you')).list).toEqual([]);
  });

  it('keeps ids and states, never a title', () => {
    saveVisit(nextVisit(Date.parse(last.at), look('task:a open'), null));
    expect(window.localStorage.getItem(KEY)).not.toContain('Secret');
    expect(loadVisit()).toEqual({ at: last.at, facts: { 'task:a': 'open' } });
  });

  it('keeps what it knew of a module that did not answer', () => {
    expect(nextVisit(0, look('task:a done'), last).facts).toEqual({
      'task:a': 'done',
      'pull:x': 'running',
    });
  });

  it('forgets what an empty answer no longer holds', () => {
    expect(nextVisit(0, { ...look(), facts: [] }, last).facts).toEqual({
      'pull:x': 'running',
    });
  });

  it.each(['', '{', '[]', '{"at":"x","facts":{}}', '{"at":"2026-12-24","facts":{"a":1}}'])(
    'takes damaged storage %j as no visit',
    (raw) => {
      window.localStorage.setItem(KEY, raw);
      expect(loadVisit()).toBeNull();
    },
  );
});
