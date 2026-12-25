import { beforeEach, describe, expect, it } from 'vitest';
import { changesSince, loadVisit, nextVisit, saveVisit, type Fact, type Visit } from '../visit';

const KEY = 'vetaos.brief.lastVisit';
const fact = (id: string, state: string): Fact => ({
  id,
  state,
  module: 'Engine',
  title: `Secret title of ${id}`,
  source: 'sample',
  place: { path: '/' },
});
const last: Visit = {
  at: '2026-12-24T22:00:00.000Z',
  facts: { 'task:a': 'open', 'task:b': 'open', 'pull:x': 'running' },
};

beforeEach(() => window.localStorage.clear());

describe('changesSince', () => {
  it('finds moved and new things, and puts what waits for the owner first', () => {
    const { list } = changesSince(last, [
      fact('task:a', 'done'),
      fact('task:b', 'open'),
      fact('task:c', 'waits for you'),
    ]);
    expect(list.map(({ id, from, to }) => [id, from, to])).toEqual([
      ['task:c', null, 'waits for you'],
      ['task:a', 'open', 'done'],
    ]);
  });

  it('counts what is gone, but not when its module did not answer', () => {
    expect(changesSince(last, [fact('task:a', 'open')]).gone).toBe(1);
  });
});

describe('the stored visit', () => {
  it('keeps ids and states, never a title', () => {
    saveVisit(nextVisit(Date.parse(last.at), [fact('task:a', 'open')], null));
    expect(window.localStorage.getItem(KEY)).not.toContain('Secret');
    expect(loadVisit()).toEqual({ at: last.at, facts: { 'task:a': 'open' } });
  });

  it('keeps what it knew of a module that did not answer', () => {
    expect(nextVisit(0, [fact('task:a', 'done')], last).facts).toEqual({
      'task:a': 'done',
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
