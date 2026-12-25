import { canonicalHarnessName } from '../../data/harnesses';
import type { PlanDataset } from '../../data/enginePlan';
import type { SavantTask, SavantWorkspace } from '../../data/savant';
import type { Source, SourceState } from '../../components/deck';
import type { Tone } from '../../components/kit/kit';
import type { RequestRead } from '../../requests/requestAdapter';
import type { RequestDetail, RequestPage, RequestRow } from '../../requests/requestContract';
import { latest, noDataReason } from '../../requests/useEngineData';
import type { VetaAction, VetaClient } from '../../shell/veta/client';
import type { Pull } from '../engine/github/githubContract';
import { pullKey } from '../engine/github/pullStatus';
import type { GitHubView } from '../engine/github/useGitHub';
import type { HarnessSample } from '../engine/overview/overviewSample';

/* Everything that waits for the owner, from the stores that exist. Plain rules, no model. */

/** Where a thing lives: a path, and the row on it. */
export interface Place {
  path: string;
  /** CSS selector of the row that shows it. */
  row?: string;
  /** Approval lists one workspace at a time, so the right one is chosen first. */
  task?: { workspaceId: string; id: string };
  /** The part of Life to show. */
  lifeTab?: 'today' | 'goals';
  /** It is in Veta's own panel, not on a page. */
  veta?: true;
}

/** Work that cannot go on before the answer. */
export interface Held {
  id: string;
  title: string;
  who: string | null;
  /** What it waits for: the ask itself or other held work. */
  after: string[];
  /** 1 waits for the ask directly, 2 waits for something at 1, and so on. */
  depth: number;
}

export interface Proof {
  title: string;
  lines: Array<{ tone: Tone; text: string }>;
}

export interface Ask {
  id: string;
  /** The screen that asks. */
  origin: string;
  /** What kind of answer it wants. */
  want: 'a yes' | 'an answer' | 'a sign-in';
  title: string;
  question: string;
  about: string | null;
  who: string | null;
  /** Since when it waits. Null when that is not recorded. */
  since: string | null;
  holds: Held[];
  /** Said when `holds` is empty: nothing else waits, or nobody recorded what does. */
  holdsNote: string;
  state: SourceState;
  facts: Array<readonly [string, string]>;
  proof: Proof[];
  files: Pull['files'];
  /** How its own screen takes the answer. Nothing is answered from the Inbox. */
  confirm: string;
  place: Place;
}

/** One place the Inbox looked at. `asks` is null when it could not be read. */
export interface Reader {
  id: string;
  name: string;
  source: Source;
  asks: number | null;
  note: string | null;
}

export interface Inbox {
  asks: Ask[];
  readers: Reader[];
  source: Source;
}

export interface AsksInput {
  now: number;
  /** True in the desktop app. There a sample never stands beside real records. */
  desktop: boolean;
  requests: { read: RequestRead<RequestPage> | null; example: boolean };
  /** Null when no task list is loaded. */
  tasks: readonly SavantTask[] | null;
  workspaces: readonly SavantWorkspace[];
  plan: PlanDataset;
  github: GitHubView;
  harnesses: Readonly<Record<string, HarnessSample>>;
  veta: { client: Pick<VetaClient, 'offline' | 'feed'>; pending: readonly VetaAction[] };
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Text from outside: one line, no characters that hide or turn text around. */
const clean = (text: string) =>
  text.replace(/\s+/g, ' ').replace(/\p{C}/gu, '').trim() || 'No title';

interface Work {
  id: string;
  title: string;
  who: string | null;
  after: readonly string[];
  done: boolean;
}

/** All unfinished work behind `id`, also through other work. A loop in the data cannot hang it. */
export function heldBehind(id: string, work: readonly Work[]): Held[] {
  const depth = new Map<string, number>();
  let edge = [id];
  for (let step = 1; edge.length && step <= work.length; step += 1) {
    const next = work.filter(
      (item) => !item.done && item.id !== id && item.after.some((from) => edge.includes(from)),
    );
    for (const item of next) depth.set(item.id, step);
    edge = next.map((item) => item.id);
  }
  return work
    .filter((item) => depth.has(item.id))
    .map((item) => ({
      id: item.id,
      title: item.title,
      who: item.who,
      after: item.after.filter((from) => from === id || depth.has(from)),
      depth: depth.get(item.id)!,
    }))
    .sort((a, b) => a.depth - b.depth);
}

const ALONE = 'Holds nothing else.';
const SAMPLE: Source = { state: 'sample', asOf: null };
const unknown = (reason: string): Source => ({ state: 'unknown', asOf: null, reason });
const NO_LIVE_LIST = 'No live list exists yet. Samples are not mixed with real records.';

export function requestFacts(detail: RequestDetail): Ask['facts'] {
  return [
    ['Files it may touch', detail.paths.map(clean).join(', ')],
    ['Minutes at most', String(detail.max_minutes)],
    ['Base commit', detail.base_sha.slice(0, 7)],
    ['Approval hash', detail.digest.slice(0, 12)],
  ];
}

function requestAsk(row: RequestRow, state: SourceState): Ask {
  const draft = row.state === 'draft';
  const reason = row.reason ? clean(row.reason.replaceAll('_', ' ')) : null;
  return {
    id: `request:${row.request_id}`,
    origin: 'Approval',
    want: draft ? 'a yes' : 'an answer',
    title: clean(row.goal),
    question: draft ? 'May this request start?' : 'It is stuck. What should happen now?',
    about: draft
      ? 'A drafted request. No run starts before you approve it.'
      : `The Engine stopped here and asks for you. ${reason ? `Reason: ${reason}.` : 'It gave no reason.'}`,
    who: canonicalHarnessName(row.lead_harness),
    since: row.created_at,
    holds: [],
    holdsNote: 'Holds only itself.',
    state,
    facts: [
      ['Kind', row.kind === 'report' ? 'Report' : 'Code change'],
      ['Lead', canonicalHarnessName(row.lead_harness)],
      ['Tools', row.harnesses.map(canonicalHarnessName).join(', ')],
      ['Repository', clean(row.repo)],
      ['Runs', `${row.runs_used} used of ${row.max_runs}`],
    ],
    proof: [],
    files: [],
    confirm: 'Approve it on Approval, beside its limits and its hash.',
    place: { path: '/engine/approval', row: `[data-testid="request-row-${row.request_id}"]` },
  };
}

function gateAsk(task: SavantTask, tasks: readonly SavantTask[], workspace: string): Ask {
  return {
    id: `gate:${task.task_id}`,
    origin: 'Approval',
    want: 'a yes',
    title: clean(task.title),
    question: 'May the work behind this gate start?',
    about: `A gate in “${workspace}”. The work is built and stands still at its check.`,
    who: canonicalHarnessName(task.harness),
    since: task.updated_at,
    holds: heldBehind(
      task.task_id,
      tasks.map((item) => ({
        id: item.task_id,
        title: clean(item.title),
        who: canonicalHarnessName(item.harness),
        after: item.depends_on,
        done: item.status === 'done',
      })),
    ),
    holdsNote: ALONE,
    state: 'sample',
    facts: [
      ['Built by', canonicalHarnessName(task.harness)],
      ['Checked by', canonicalHarnessName(task.verifier)],
      ['Priority', task.priority],
      ['Time used', `${task.elapsed} of ${task.budget}`],
    ],
    proof: [
      {
        title: 'Steps it recorded',
        lines: task.stepLog.map((text) => ({ tone: 'idle', text: clean(text) })),
      },
    ],
    files: [],
    confirm: 'Approve or hold it on Approval. It warns there that a run cannot be taken back.',
    place: {
      path: '/engine/approval',
      row: `[data-testid="approval-task-${task.task_id}"]`,
      task: { workspaceId: task.workspace_id, id: task.task_id },
    },
  };
}

function planAsks(plan: PlanDataset): Ask[] {
  if (plan.dispatch.status !== 'not-dispatched') return [];
  return plan.dispatch.scopeTaskIds.flatMap((id): Ask[] => {
    const task = plan.tasks.find((item) => item.id === id);
    if (!task || task.status !== 'ready') return [];
    return [
      {
        id: `plan:${id}`,
        origin: 'Plan',
        want: 'a yes',
        title: task.title,
        question: 'Send this task to a harness?',
        about: task.scope,
        who: task.role,
        since: null,
        holds: heldBehind(
          id,
          plan.tasks.map((item) => ({
            id: item.id,
            title: item.title,
            who: item.harness ?? item.role,
            after: item.dependsOn,
            done: item.status === 'complete',
          })),
        ),
        holdsNote: ALONE,
        state: 'sample',
        facts: [
          ['Project', plan.project.name],
          ['Task', `${id}, revision ${task.latestEdit.revision}`],
          ['Role', task.role],
          ['Harness', plan.dispatch.harness],
        ],
        proof: [
          {
            title: 'What it has to meet',
            lines: task.acceptance.map((item) => ({
              tone: item.met ? 'ok' : 'idle',
              text: `${item.met ? 'Met' : 'Open'}: ${item.text}`,
            })),
          },
          {
            title: 'Decided so far',
            lines: (task.decisions ?? []).map((text) => ({ tone: 'ok', text })),
          },
        ],
        files: [],
        confirm: 'Plan shows what would be sent. It has no send button in this build.',
        place: { path: '/engine/plan', row: `[data-testid="plan-task-${id}"]` },
      },
    ];
  });
}

/** What GitHub would take from the owner now, or null while checks run, fail or block it. */
export function pullWants(pull: Pull): 'approve' | 'merge' | null {
  if (pull.state !== 'open' || pull.mergeable === false) return null;
  if (pull.checks.some((check) => check.state === 'fail' || check.state === 'running')) return null;
  if (pull.review === 'approved') return pull.mergeable === true ? 'merge' : null;
  return pull.canApprove ? 'approve' : null;
}

const CHECK_TONE = { pass: 'ok', fail: 'fail', running: 'wait', skipped: 'idle' } as const;
const CHECK_WORD = { pass: 'passed', fail: 'failed', running: 'runs', skipped: 'skipped' } as const;

function pullAsk(pull: Pull, want: 'approve' | 'merge', state: SourceState): Ask {
  return {
    id: `pull:${pullKey(pull)}`,
    origin: 'GitHub',
    want: 'a yes',
    title: `#${pull.number} ${clean(pull.title)}`,
    question: want === 'merge' ? `Merge it into ${pull.base}?` : 'Approve this change?',
    about:
      want === 'merge'
        ? 'It is approved and its checks passed.'
        : 'Its checks passed. It has no approval yet.',
    who: pull.repo.split('/').pop() ?? pull.repo,
    since: pull.updatedAt,
    holds: [],
    holdsNote: 'GitHub does not say what waits for it.',
    state,
    facts: [
      ['Branch', `${clean(pull.branch)} into ${pull.base}`],
      ['Commit', pull.headSha.slice(0, 7)],
      ['Behind', pull.behind === null ? 'not known' : plural(pull.behind, 'commit')],
      ['Files', String(pull.files.length)],
    ],
    proof: [
      {
        title: 'Checks',
        lines: pull.checks.map((check) => ({
          tone: CHECK_TONE[check.state],
          text: `${check.name} ${CHECK_WORD[check.state]}`,
        })),
      },
    ],
    files: pull.files,
    confirm: `${want === 'merge' ? 'Merge' : 'Approve'} it in the pull request on Overview. The desktop app asks once more before it sends.`,
    place: { path: '/engine/overview', row: `[data-testid="overview-pull-${pull.number}"]` },
  };
}

function signInAsk(id: string, sample: HarnessSample): Ask {
  const name = canonicalHarnessName(id);
  return {
    id: `signin:${id}`,
    origin: 'Fleet',
    want: 'a sign-in',
    title: `${name} is signed out`,
    question: 'Sign in again?',
    about: 'It takes no work until you sign in on its machine.',
    who: sample.machine,
    since: null,
    holds: [],
    holdsNote: 'No open task is given to it.',
    state: 'sample',
    facts: [
      ['Machine', sample.machine],
      ['Last run', sample.lastRun],
      ['Last error', sample.lastError ?? 'None'],
    ],
    proof: [],
    files: [],
    confirm: 'Sign in on the machine itself. Fleet only shows the state.',
    place: { path: '/engine/fleet', row: `[data-fleet-harness="${id}"] button` },
  };
}

const vetaAsk = (action: VetaAction, state: SourceState): Ask => ({
  id: `veta:${action.confirmId}`,
  origin: 'Veta',
  want: 'a yes',
  title: clean(action.say),
  question: 'Should Veta do this?',
  about: null,
  who: 'Veta',
  since: null,
  holds: [],
  holdsNote: 'Holds only her answer.',
  state,
  facts: [],
  proof: [
    {
      title: 'What will change',
      lines: action.changes.map((text) => ({ tone: 'idle', text: clean(text) })),
    },
  ],
  files: [],
  confirm: 'Confirm or cancel it in Veta’s panel.',
  place: { path: '', veta: true },
});

const RANK: Record<SourceState, number> = { live: 0, stale: 1, sample: 2, unknown: 3 };

/** The least trusted of what was read decides the badge. What was not read is named beside it. */
export function mergeSources(
  readers: readonly Pick<Reader, 'name' | 'source'>[],
  /** Names of the readers whose rows are on the panel. Without rows, every reader that answered. */
  shown?: ReadonlySet<string>,
): Source {
  const read = readers.filter((reader) => reader.source.state !== 'unknown');
  const missing = readers.filter((reader) => reader.source.state === 'unknown');
  const names = missing.map((reader) => reader.name).join(', ');
  if (!read.length) return unknown(names ? `Not read: ${names}.` : 'Nothing was read.');
  const used = read.filter((reader) => shown?.has(reader.name));
  const worst = [...(used.length ? used : read)].sort(
    (a, b) =>
      RANK[b.source.state] - RANK[a.source.state] ||
      Date.parse(a.source.asOf ?? '') - Date.parse(b.source.asOf ?? ''),
  )[0]!;
  return {
    state: worst.source.state,
    asOf: worst.source.asOf,
    ...(names ? { reason: `Not read: ${names}.` } : {}),
  };
}

function requestSource({ desktop, requests }: AsksInput): Source {
  if (requests.example) {
    return desktop ? unknown('This app has no link to the Engine’s requests.') : SAMPLE;
  }
  const snapshot = latest(requests.read);
  if (!snapshot) return unknown(noDataReason(requests.read));
  const failed = requests.read!.state !== 'live' && requests.read!.state !== 'old';
  return {
    state: requests.read!.state === 'live' ? 'live' : 'stale',
    asOf: snapshot.fetched_at,
    ...(failed ? { reason: noDataReason(requests.read) } : {}),
  };
}

function githubSource(github: GitHubView, desktop: boolean): Source {
  if (github.source === 'sample') return desktop ? unknown(NO_LIVE_LIST) : SAMPLE;
  if ('reason' in github) return unknown(github.reason);
  return { state: github.source === 'live' ? 'live' : 'stale', asOf: github.fetchedAt };
}

/** Most held work first, then what waits longest. Without a time it goes after the ones that have one. */
export function byHold(a: Ask, b: Ask): number {
  const since = (ask: Ask) => {
    const at = Date.parse(ask.since ?? '');
    return Number.isNaN(at) ? Infinity : at;
  };
  const order = b.holds.length - a.holds.length;
  if (order) return order;
  const [first, second] = [since(a), since(b)];
  return first === second ? a.id.localeCompare(b.id) : first - second;
}

export function buildInbox(input: AsksInput): Inbox {
  const { desktop, now, tasks, workspaces, plan, github, harnesses, veta } = input;
  const readers: Reader[] = [];
  const asks: Ask[] = [];
  const add = (
    id: string,
    name: string,
    source: Source,
    build: () => Ask[],
    note: string | null = null,
  ) => {
    const found = source.state === 'unknown' ? null : build();
    readers.push({ id, name, source, asks: found?.length ?? null, note: source.reason ?? note });
    if (found) asks.push(...found);
  };
  const samples = (loaded: boolean): Source =>
    desktop ? unknown(NO_LIVE_LIST) : loaded ? SAMPLE : unknown('Live tasks are not read yet.');

  const page = requestSource(input);
  const snapshot = latest(input.requests.read);
  add(
    'requests',
    'Requests',
    // The example list answers a moment later. Until then it is not an empty list.
    page.state === 'sample' && !snapshot ? unknown('Reading the example requests.') : page,
    () =>
      snapshot!.data.requests
        .filter((row) => row.state === 'draft' || row.state === 'needs_owner')
        .map((row) => requestAsk(row, page.state)),
    snapshot?.data.next
      ? `Only the newest ${plural(snapshot.data.requests.length, 'request')}.`
      : null,
  );

  const open = new Map(
    workspaces
      .filter((item) => item.status === 'open')
      .map((item) => [item.workspace_id, item.name]),
  );
  add('gates', 'Gates', samples(tasks !== null), () =>
    tasks!
      .filter((task) => task.gateState === 'AWAITING APPROVAL' && open.has(task.workspace_id))
      .map((task) => gateAsk(task, tasks!, open.get(task.workspace_id)!)),
  );
  add('plan', 'Plan', samples(true), () => planAsks(plan));

  const pulls = githubSource(github, desktop);
  const later = github.pulls.filter(
    (pull) => (pull.state === 'open' || pull.state === 'draft') && !pullWants(pull),
  ).length;
  add(
    'github',
    'GitHub',
    pulls,
    () =>
      github.pulls.flatMap((pull) => {
        const want = pullWants(pull);
        return want ? [pullAsk(pull, want, pulls.state)] : [];
      }),
    later ? `${later} not ready yet` : null,
  );
  add('fleet', 'Sign-ins', samples(true), () =>
    Object.entries(harnesses)
      .filter(([, item]) => !item.signedIn)
      .map(([id, item]) => signInAsk(id, item)),
  );
  const hers: Source = veta.client.offline
    ? unknown('No brain is connected to Veta.')
    : {
        state: veta.client.feed.toLowerCase() as SourceState,
        asOf: new Date(now).toISOString(),
      };
  add('veta', 'Veta', hers, () => veta.pending.map((action) => vetaAsk(action, hers.state)));
  add(
    'clipping',
    'Clipping',
    unknown('Its review list is written into the page, not kept in a store.'),
    () => [],
  );

  asks.sort(byHold);
  const shown = new Set(readers.filter((reader) => reader.asks).map((reader) => reader.name));
  return { asks, readers, source: mergeSources(readers, shown) };
}

/** All held work, each counted once although two asks can hold it. */
export const heldCount = (asks: readonly Ask[]) =>
  new Set(asks.flatMap((ask) => ask.holds.map((item) => `${ask.origin}:${item.id}`))).size;

/** The five-second answer. */
export function inboxWords({ asks, source }: Inbox): string {
  if (source.state === 'unknown') return 'Not known if anything waits for you.';
  const [first] = asks;
  if (!first) {
    return source.reason
      ? 'Nothing waits for you in what was read.'
      : 'Nothing waits for you. All work can go on.';
  }
  const waits = `${plural(asks.length, 'decision waits', 'decisions wait')} for you.`;
  const held = heldCount(asks);
  if (!held) return `${waits} None of them holds other work.`;
  return first.holds.length === held
    ? `${waits} The first one holds all ${plural(held, 'blocked task')}.`
    : `${waits} The first one frees ${first.holds.length} of ${plural(held, 'blocked task')}.`;
}

/** "3 h", "29 d". Null when it was not recorded or lies in the future. */
export function waited(since: string | null, now: number): string | null {
  const ms = now - Date.parse(since ?? '');
  if (Number.isNaN(ms) || ms < -60_000) return null;
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return minutes < 2880 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} d`;
}
