import { beforeEach, describe, expect, it } from 'vitest';
import type { Reader } from '../../inbox/asks';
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
});
const last: Visit = {
  at: '2026-12-24T22:00:00.000Z',
  facts: { 'task:a': 'open', 'task:b': 'open', 'pull:x': 'running' },
};

beforeEach(() => window.localStorage.clear());

describe('changesSince', () => {
  it('finds moved and new things, and puts what waits for the owner first', () => {
    const { list } = changesSince(last, look('task:a done', 'task:b open', 'task:c waits for you'));
    expect(list.map(({ id, from, to }) => [id, from, to])).toEqual([
      ['task:c', null, 'waits for you'],
      ['task:a', 'open', 'done'],
    ]);
  });

  it('counts what is gone, but not when its module did not answer', () => {
    expect(changesSince(last, look('task:a open')).gone).toBe(1);
  });

  it('counts what is gone when its module answered with an empty list', () => {
    expect(changesSince(last, { facts: [], read: new Set(['task']) })).toEqual({
      list: [],
      gone: 2,
    });
  });
});

describe('readLook', () => {
  const reader = (id: string, asks: number | null, partial?: boolean) =>
    ({ id, asks, partial }) as unknown as Reader;
  const read = (readers: Reader[], list: [] | null) =>
    readLook({
      inbox: { asks: [], readers, source: { state: 'live', asOf: null } },
      tasks: list,
      pulls: list,
      pullState: 'live',
      school: list,
      life: list,
    });

  it('tells an empty answer from no answer', () => {
    const full = ['requests', 'plan', 'fleet', 'veta'].map((id) => reader(id, 0));
    expect(isPartial(read(full, []))).toBe(false);
    expect([...read([reader('requests', 0), reader('veta', null)], null).read]).toEqual([
      'request',
    ]);
    // The rest of a long list was not seen, so nothing in it is gone.
    expect(read([reader('requests', 3, true)], null).read.size).toBe(0);
  });
});

describe('the stored visit', () => {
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
    expect(nextVisit(0, { facts: [], read: new Set(['task']) }, last).facts).toEqual({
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
