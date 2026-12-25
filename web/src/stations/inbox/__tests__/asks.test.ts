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
  mergeSources,
  needsYou,
  pullPlace,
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
  github: { pulls: GITHUB_SAMPLE.pulls, source: 'sample', fetchedAt: null, reason: null },
  harnesses: HARNESS_SAMPLE,
  veta: { client: { offline: 'No brain.', feed: 'LIVE' }, pending: [] },
  ...over,
});

const reader = (inbox: ReturnType<typeof buildInbox>, id: string) =>
  inbox.readers.find((item) => item.id === id)!;

describe('the order of the queue', () => {
  it('puts what holds most work first, then what waits longest', () => {
    const { asks } = buildInbox(input());
    expect(asks.map((ask) => [ask.id.split(':')[0], ask.holds?.length ?? null])).toEqual([
      ['plan', 3],
      ['gate', 1],
      ['gate', 1],
      ['pull', null],
      ['request', null],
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
    const held = heldBehind('a', [work('a', ['c']), work('b', ['a', 'c']), work('c', ['b'])]);
    expect(held.map((item) => [item.id, item.depth])).toEqual([
      ['b', 1],
      ['c', 2],
    ]);
  });

  it('stands behind the last thing it waits for, not the first', () => {
    const held = heldBehind('a', [work('a', []), work('b', ['a', 'c']), work('c', ['a'])]);
    expect(held.map((item) => [item.id, item.depth])).toEqual([
      ['c', 1],
      ['b', 2],
    ]);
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
        github: { source: 'denied', pulls: [], fetchedAt: null, reason: 'No access.' },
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

describe('the total', () => {
  it('counts what waits for a decision, and is not zero when nothing was read', () => {
    const inbox = buildInbox(input());
    expect(needsYou(inbox)).toBe(6);
    expect(inboxWords(inbox)).toMatch(/^6 decisions wait for you\./);
    expect(needsYou({ ...inbox, asks: [] })).toBe(0);
    expect(needsYou({ ...inbox, asks: [], source: { state: 'unknown', asOf: null } })).toBeNull();
  });

  it('is a least number while the list goes on', () => {
    const read = list([row()]);
    const page = { ...read, data: { ...read.data, next: '2026-12-24' } as RequestPage };
    const inbox = buildInbox(input({ desktop: true, requests: { read: page, example: false } }));
    expect(inboxWords(inbox)).toMatch(/^At least 1 decision waits for you\./);
  });
});

it('opens the pull request of the right repository', () => {
  const pull = GITHUB_SAMPLE.pulls.find((item) => item.number === 39)!;
  const twins = ['one/A', 'two/B'].map((repo) => ({ ...pull, repo, number: 7 }));
  const github = { source: 'sample' as const, pulls: twins, fetchedAt: null, reason: null };
  const { asks } = buildInbox(input({ github }));
  expect(
    asks.filter((ask) => ask.origin === 'GitHub').map((ask) => [ask.id, ask.place.pull]),
  ).toEqual([
    ['pull:one/A#7', 'one/A#7'],
    ['pull:two/B#7', 'two/B#7'],
  ]);
  expect(pullPlace(twins[1]!).path).toBe('/engine/github');
});

describe('what nobody records', () => {
  const live = (over: Partial<AsksInput> = {}) =>
    buildInbox(
      input({ desktop: true, requests: { read: list([row()]), example: false }, ...over }),
    );

  it('is said as not known, in the row and in the sentence', () => {
    const inbox = live();
    expect(inbox.asks[0]!.holds).toBeNull();
    expect(inboxWords(inbox)).toBe('1 decision waits for you. What it holds is not recorded.');
  });

  it('is not claimed for a tool that is signed out: its open tasks are counted', () => {
    const task = DEMO_SNAPSHOT.tasks.find((item) => item.status !== 'done')!;
    const signIn = (tasks: AsksInput['tasks']) =>
      buildInbox(input({ tasks })).asks.find((ask) => ask.id === 'signin:opencode')!;
    expect(signIn([{ ...task, harness: 'opencode' }]).holds).toHaveLength(1);
    expect(signIn([])).toMatchObject({ holds: [], holdsNote: 'No open task is given to it.' });
    expect(signIn(null)).toMatchObject({ holds: null, holdsNote: 'Its tasks were not read.' });
  });

  it('does not call a pull request without checks passed', () => {
    const pull = GITHUB_SAMPLE.pulls.find((item) => item.number === 39)!;
    const about = (over: Partial<Pull>) =>
      buildInbox(
        input({
          github: {
            source: 'sample',
            pulls: [{ ...pull, ...over } as Pull],
            fetchedAt: null,
            reason: null,
          },
        }),
      ).asks.find((ask) => ask.origin === 'GitHub')?.about;
    expect(about({ checks: [] })).toBe('It is approved. GitHub reports no checks for it.');
    expect(about({})).toMatch(/passed\.$/);
  });
});

describe('the age of a source', () => {
  const at = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
  const read = (minutes: number) => ({ ...list([row()]), fetched_at: at(minutes) });
  const pulls = (minutes: number): AsksInput['github'] => ({
    source: 'live',
    pulls: GITHUB_SAMPLE.pulls,
    fetchedAt: at(minutes),
    reason: null,
  });

  it('stays with each ask, not with the first reader of the same state', () => {
    const { asks } = buildInbox(
      input({
        desktop: true,
        requests: { read: read(60), example: false },
        github: { ...pulls(180), source: 'cached' },
      }),
    );
    const age = (kind: string) => asks.find((ask) => ask.id.startsWith(kind))?.asOf;
    expect(age('request')).toBe(at(60));
    expect(age('pull')).toBe(at(180));
  });

  it('turns a read that was live into a stale one', () => {
    const state = (minutes: number, id: string) =>
      reader(
        buildInbox(
          input({
            desktop: true,
            requests: { read: read(minutes), example: false },
            github: pulls(minutes),
          }),
        ),
        id,
      ).source.state;
    expect([state(1, 'requests'), state(3, 'requests')]).toEqual(['live', 'stale']);
    expect([state(9, 'github'), state(11, 'github')]).toEqual(['live', 'stale']);
  });

  it('is not made up for Veta, and an unknown age counts as the oldest', () => {
    const veta = { client: { offline: null, feed: 'STALE' as const }, pending: [] };
    const inbox = buildInbox(input({ veta: veta as unknown as AsksInput['veta'] }));
    expect(reader(inbox, 'veta').source).toEqual({ state: 'stale', asOf: null });
    const source = (asOf: string | null) => ({
      name: String(asOf),
      source: { state: 'stale' as const, asOf },
    });
    expect(mergeSources([source(at(5)), source(null), source(at(50))]).asOf).toBeNull();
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
