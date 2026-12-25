import { describe, expect, it } from 'vitest';
import { planFixture } from '../../../data/enginePlan';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import type { RequestPage, RequestRow } from '../../../requests/requestContract';
import type { Pull } from '../../engine/github/githubContract';
import { GITHUB_SAMPLE } from '../../engine/github/githubSample';
import { HARNESS_SAMPLE } from '../../engine/overview/overviewSample';
import {
  buildInbox,
  byHold,
  heldBehind,
  heldCount,
  inboxWords,
  pullWants,
  waited,
  type Ask,
  type AsksInput,
} from '../asks';

const NOW = Date.parse('2026-12-25T12:00:00Z');

const row = (over: Partial<RequestRow> = {}): RequestRow =>
  ({
    request_id: 'r-1',
    state: 'draft',
    reason: null,
    kind: 'code',
    goal: 'Show the age of the ledger',
    repo: 'example/vetaos',
    lead_harness: 'claude',
    harnesses: ['claude'],
    runs_used: 0,
    max_runs: 2,
    created_at: '2026-12-24T12:00:00Z',
    deadline_at: null,
    run_states: [],
    ...over,
  }) as RequestRow;

const list = (requests: RequestRow[], state: 'live' | 'old' = 'live') => ({
  state,
  fetched_at: '2026-12-25T11:59:50Z',
  data: { requests, next: null } as unknown as RequestPage,
});

const input = (over: Partial<AsksInput> = {}): AsksInput => ({
  now: NOW,
  desktop: false,
  requests: { read: list([row()]), example: true },
  tasks: DEMO_SNAPSHOT.tasks,
  workspaces: DEMO_SNAPSHOT.workspaces,
  plan: planFixture.getPlan(),
  github: { ...GITHUB_SAMPLE, source: 'sample', fetchedAt: null, bridge: null },
  harnesses: HARNESS_SAMPLE,
  veta: { client: { offline: 'No brain.', feed: 'LIVE' }, pending: [] },
  ...over,
});

const reader = (inbox: ReturnType<typeof buildInbox>, id: string) =>
  inbox.readers.find((item) => item.id === id)!;

describe('the order of the queue', () => {
  it('puts what holds most work first, then what waits longest', () => {
    const { asks } = buildInbox(input());
    expect(asks.map((ask) => [ask.id.split(':')[0], ask.holds.length])).toEqual([
      ['plan', 3],
      ['gate', 1],
      ['gate', 1],
      ['pull', 0],
      ['request', 0],
      ['signin', 0],
    ]);
    expect(asks[1]!.id).toBe('gate:demo-s02');
  });

  it('puts an ask without a time after the ones that have one', () => {
    const ask = (id: string, since: string | null) => ({ id, since, holds: [] }) as unknown as Ask;
    const sorted = [ask('a', null), ask('c', '2026-12-02'), ask('b', '2026-12-01')].sort(byHold);
    expect(sorted.map((item) => item.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('held work', () => {
  const work = (id: string, after: string[], done = false) => ({
    id,
    title: id,
    who: null,
    after,
    done,
  });

  it('counts work behind other work, and leaves finished work out', () => {
    const held = heldBehind('a', [
      work('a', []),
      work('b', ['a']),
      work('c', ['b']),
      work('d', ['a'], true),
    ]);
    expect(held.map((item) => [item.id, item.depth])).toEqual([
      ['b', 1],
      ['c', 2],
    ]);
  });

  it('does not hang on a loop in the data', () => {
    expect(
      heldBehind('a', [work('a', ['c']), work('b', ['a', 'c']), work('c', ['b'])]),
    ).toHaveLength(2);
  });

  it('counts one held task once although two asks hold it', () => {
    const held = heldBehind('a', [work('a', []), work('b', ['a'])]);
    const ask = (id: string) => ({ id, origin: 'Plan', holds: held }) as unknown as Ask;
    expect(heldCount([ask('x'), ask('y')])).toBe(1);
  });
});

describe('what counts as a question for the owner', () => {
  it('takes drafts and stuck requests, nothing that runs or ended', () => {
    const states = ['draft', 'needs_owner', 'active', 'checking', 'done', 'stopped'] as const;
    const rows = states.map((state) => row({ request_id: state, state }));
    const { asks } = buildInbox(input({ requests: { read: list(rows), example: false } }));
    const found = asks.filter((ask) => ask.id.startsWith('request:'));
    expect(found.map((ask) => ask.id).sort()).toEqual(['request:draft', 'request:needs_owner']);
    expect(found.every((ask) => ask.state === 'live')).toBe(true);
  });

  it('leaves gates of a closed workspace out', () => {
    const closed = DEMO_SNAPSHOT.workspaces.map((item) => ({ ...item, status: 'closed' }));
    expect(reader(buildInbox(input({ workspaces: closed })), 'gates').asks).toBe(0);
  });

  it('asks for a merge or an approval only when the checks passed', () => {
    const ready = GITHUB_SAMPLE.pulls.find((pull) => pull.number === 39)!;
    expect(pullWants(ready)).toBe('merge');
    expect(pullWants({ ...ready, mergeable: null })).toBeNull();
    const fresh: Pull = { ...ready, review: 'none', canApprove: true } as Pull;
    expect(pullWants(fresh)).toBe('approve');
    const check = { ...ready.checks[0]!, state: 'running' as const };
    expect(pullWants({ ...fresh, checks: [check] })).toBeNull();
  });

  it('takes the hiding characters out of text from outside', () => {
    const goal = 'Pay\u202e now\n\nplease\u200b';
    const { asks } = buildInbox(
      input({ requests: { read: list([row({ goal })]), example: false } }),
    );
    expect(asks.find((ask) => ask.id === 'request:r-1')!.title).toBe('Pay now please');
  });
});

describe('what was not read', () => {
  it('is not known, never zero', () => {
    const inbox = buildInbox(
      input({
        tasks: null,
        requests: { read: { state: 'denied' }, example: false },
        github: {
          source: 'denied',
          pulls: [],
          reason: 'No access.',
        } as unknown as AsksInput['github'],
      }),
    );
    for (const id of ['requests', 'gates', 'github', 'clipping']) {
      expect(reader(inbox, id)).toMatchObject({ asks: null, source: { state: 'unknown' } });
      expect(reader(inbox, id).source.reason).toBeTruthy();
    }
    expect(inbox.source.reason).toContain('Requests, Gates, GitHub, Veta, Clipping');
  });

  it('does not say all is clear while something was not read', () => {
    const inbox = buildInbox(input({ tasks: null }));
    const words = inboxWords({ ...inbox, asks: [] });
    expect(words).toBe('Nothing waits for you in what was read.');
    expect(inboxWords({ ...inbox, asks: [], source: { state: 'unknown', asOf: null } })).toBe(
      'Not known if anything waits for you.',
    );
  });

  it('never puts a sample beside the records of the desktop app', () => {
    const inbox = buildInbox(
      input({ desktop: true, requests: { read: list([row()]), example: false } }),
    );
    expect(inbox.asks.map((ask) => ask.id)).toEqual(['request:r-1']);
    expect(inbox.source.state).toBe('live');
    expect(inbox.readers.some((item) => item.source.state === 'sample')).toBe(false);
  });

  it('takes the least trusted source it shows for the badge', () => {
    const mixed = buildInbox(input({ requests: { read: list([row()]), example: false } }));
    expect(mixed.source.state).toBe('sample');
  });
});

describe('waited', () => {
  it('says minutes, hours and days, and nothing for no time', () => {
    const ago = (ms: number) => waited(new Date(NOW - ms).toISOString(), NOW);
    expect(ago(5 * 60_000)).toBe('5 min');
    expect(ago(26 * 3_600_000)).toBe('26 h');
    expect(ago(72 * 3_600_000)).toBe('3 d');
    expect(waited(null, NOW)).toBeNull();
    expect(ago(-3_600_000)).toBeNull();
  });
});
