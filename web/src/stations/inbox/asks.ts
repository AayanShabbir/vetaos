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
import { waitsForOwner } from '../engine/plan/planForecast';
import type { HarnessSample } from '../engine/overview/overviewSample';

/* Everything that waits for the owner, from the stores that exist. Plain rules, no model. */

/** Where a thing lives: a path, and the row on it. */
export interface Place {
  path: string;
  /** CSS selector of the row that shows it. */
  row?: string;
  /** CSS selector of the switch that shows the part of the screen with the row. */
  via?: string;
  /** Approval lists one workspace at a time, so the right one is chosen first. */
  task?: { workspaceId: string; id: string };
  /** The pull request that GitHub opens on, by `pullKey`: two repositories can both have a #7. */
  pull?: string;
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
  /** What the answer itself lets go on. */
  then: string;
  /** One more fact beside it. Without one the graphic says `holdsNote` there. */
  detail?: string;
  /** Null when nobody records what waits for it. That is not the same as none. */
  holds: Held[] | null;
  /** Said when there is no held work to show: none waits, or nobody records it. */
  holdsNote: string;
  state: SourceState;
  /** When its own source was read. */
  asOf: string | null;
  facts: Array<readonly [string, string]>;
  proof: Proof[];
  files: Pull['files'];
  /** How its own screen takes the answer. Nothing is answered from the Inbox. */
  confirm: string;
  place: Place;
}

/** An ask before its source has put the time of the read on it. */
type Draft = Omit<Ask, 'asOf'>;

/** One place the Inbox looked at. `asks` is null when it could not be read. */
export interface Reader {
  id: string;
  name: string;
  /** What it asks when it asks. */
  wants: string;
  /** Where the owner can look himself. Null when no screen shows it. */
  place: Place | null;
  source: Source;
  asks: number | null;
  /** True when its list goes on after what was read. */
  partial?: boolean;
  note: string | null;
}

export interface Inbox {
  asks: Ask[];
  readers: Reader[];
  source: Source;
}

/** What the Inbox needs of the GitHub view. */
export interface GitHubFacts {
  source: GitHubView['source'];
  pulls: readonly Pull[];
  fetchedAt: string | null;
  /** Why it could not be read. */
  reason: string | null;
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
  github: GitHubFacts;
  harnesses: Readonly<Record<string, HarnessSample>>;
  veta: { client: Pick<VetaClient, 'offline' | 'feed'>; pending: readonly VetaAction[] };
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** GitHub shows one repository at a time and presses the pull request it opened on. */
export const pullPlace = (pull: Pick<Pull, 'repo' | 'number'>): Place => ({
  path: '/engine/github',
  pull: pullKey(pull),
  row: `[data-testid="pull-pick-${pull.number}"][aria-pressed="true"]`,
});

/** School opens empty. Its own switch shows the sample, and only then are there rows. */
export const schoolPlace = (id?: string): Place => ({
  path: '/school',
  via: '[data-testid="school-show-sample"]',
  row: id ? `[data-testid="school-row-${id}"] button` : '[data-testid="school-rows"]',
});

const SCREENS: Readonly<Record<string, string>> = {
  '/engine/approval': 'Approval',
  '/engine/plan': 'Plan',
  '/engine/github': 'GitHub',
  '/engine/fleet': 'Fleet',
  '/inbox': 'Inbox',
  '/life': 'Life',
  '/school': 'School',
  '/fitness': 'Fitness',
  '/money': 'Money',
};
/** The name of the screen it opens. */
export const placeName = (place: Place) =>
  place.veta ? 'Veta' : (SCREENS[place.path.split('?')[0]!] ?? 'its screen');
/** The words on a button that goes there. */
export const openLabel = (place: Place) =>
  place.veta ? 'Open Veta' : `Open in ${placeName(place)}`;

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

/**
 * All unfinished work behind `id`, also through other work. Work stands one step behind the last thing
 * it waits for. In a loop nothing is last, so what is nearest to the ask goes first.
 */
export function heldBehind(id: string, work: readonly Work[]): Held[] {
  const near = new Map([[id, 0]]);
  let edge = [id];
  for (let step = 1; edge.length; step += 1) {
    const next = work.filter(
      (item) => !item.done && !near.has(item.id) && item.after.some((from) => edge.includes(from)),
    );
    for (const item of next) near.set(item.id, step);
    edge = next.map((item) => item.id);
  }
  const depth = new Map([[id, 0]]);
  const open = work
    .filter((item) => item.id !== id && near.has(item.id))
    .sort((a, b) => near.get(a.id)! - near.get(b.id)!);
  while (open.length) {
    const free = open.findIndex((item) =>
      item.after.every((from) => !near.has(from) || depth.has(from)),
    );
    const [item] = open.splice(Math.max(0, free), 1);
    depth.set(item!.id, 1 + Math.max(0, ...item!.after.map((from) => depth.get(from) ?? 0)));
  }
  return work
    .filter((item) => item.id !== id && depth.has(item.id))
    .map((item) => ({
      id: item.id,
      title: item.title,
      who: item.who,
      after: item.after.filter((from) => depth.has(from)),
      depth: depth.get(item.id)!,
    }))
    .sort((a, b) => a.depth - b.depth);
}

const ALONE = 'Holds nothing else.';
const SAMPLE: Source = { state: 'sample', asOf: null };
const unknown = (reason: string): Source => ({ state: 'unknown', asOf: null, reason });
/** In the desktop app. A sample is not put in its place, because it would stand beside real records. */
export const NO_LIVE_LIST = 'No live list exists yet.';

export function requestFacts(detail: RequestDetail): Ask['facts'] {
  return [
    ['Files it may touch', detail.paths.map(clean).join(', ')],
    ['Minutes at most', String(detail.max_minutes)],
    ['Base commit', detail.base_sha.slice(0, 7)],
    ['Approval hash', detail.digest.slice(0, 12)],
  ];
}

function requestAsk(row: RequestRow, state: SourceState): Draft {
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
    then: draft ? 'This request starts' : 'This request moves again',
    detail: `${canonicalHarnessName(row.lead_harness)} leads, ${
      draft
        ? `${plural(row.max_runs, 'run')} at most`
        : `${row.runs_used} of ${plural(row.max_runs, 'run')} used`
    }`,
    holds: null,
    holdsNote: 'The Engine does not record what waits for it.',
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
    confirm: draft
      ? 'Approve it on Approval, beside its limits and its hash.'
      : 'Read on Approval why it stopped, and decide there.',
    place: { path: '/engine/approval', row: `[data-testid="request-row-${row.request_id}"]` },
  };
}

function gateAsk(task: SavantTask, tasks: readonly SavantTask[], workspace: string): Draft {
  return {
    id: `gate:${task.task_id}`,
    origin: 'Approval',
    want: 'a yes',
    title: clean(task.title),
    question: 'May the work behind this gate start?',
    about: `A gate in “${workspace}”. The work is built and stands still at its check.`,
    who: canonicalHarnessName(task.harness),
    since: task.updated_at,
    then: 'This work goes on',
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

function planAsks(plan: PlanDataset): Draft[] {
  if (plan.dispatch.status !== 'not-dispatched') return [];
  return plan.dispatch.scopeTaskIds.flatMap((id): Draft[] => {
    const task = plan.tasks.find((item) => item.id === id);
    if (!task || !waitsForOwner(task, plan.tasks)) return [];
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
        then: 'A harness starts this task',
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
  // Somebody asked for changes, so it waits for its author.
  if (pull.review === 'changes') return null;
  if (pull.checks.some((check) => check.state === 'fail' || check.state === 'running')) return null;
  if (pull.review === 'approved') return pull.mergeable === true ? 'merge' : null;
  return pull.canApprove ? 'approve' : null;
}

const CHECK_TONE = { pass: 'ok', fail: 'fail', running: 'wait', skipped: 'idle' } as const;
const CHECK_WORD = { pass: 'passed', fail: 'failed', running: 'runs', skipped: 'skipped' } as const;

/** No check at all is not a passed check. */
function checkWords({ checks }: Pull): string {
  if (!checks.length) return 'GitHub reports no checks for it.';
  const passed = checks.filter((check) => check.state === 'pass').length;
  return passed === checks.length
    ? `${passed === 1 ? 'Its one check' : `All ${passed} checks`} passed.`
    : `${passed} of ${plural(checks.length, 'check')} passed, the rest were skipped.`;
}

function pullAsk(pull: Pull, want: 'approve' | 'merge', state: SourceState): Draft {
  return {
    id: `pull:${pullKey(pull)}`,
    origin: 'GitHub',
    want: 'a yes',
    title: `#${pull.number} ${clean(pull.title)}`,
    question: want === 'merge' ? `Merge it into ${pull.base}?` : 'Approve this change?',
    about: `${want === 'merge' ? 'It is approved.' : 'It has no approval yet.'} ${checkWords(pull)}`,
    who: pull.repo.split('/').pop() ?? pull.repo,
    since: pull.updatedAt,
    then: want === 'merge' ? `It goes into ${pull.base}` : 'It counts as approved',
    holds: null,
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
    confirm: `${want === 'merge' ? 'Merge' : 'Approve'} it on GitHub, in Engine. The desktop app asks once more before it sends.`,
    place: pullPlace(pull),
  };
}

function signInAsk(id: string, sample: HarnessSample, tasks: readonly SavantTask[] | null): Draft {
  const name = canonicalHarnessName(id);
  // Its own open tasks stand still. What waits for those tasks is not followed any further.
  const own = tasks?.filter(
    (task) => task.status !== 'done' && canonicalHarnessName(task.harness) === name,
  );
  return {
    id: `signin:${id}`,
    origin: 'Fleet',
    want: 'a sign-in',
    title: `${name} is signed out`,
    question: 'Sign in again?',
    about: 'It takes no work until you sign in on its machine.',
    who: sample.machine,
    since: null,
    then: `${name} takes work again`,
    holds:
      own?.map((task) => ({
        id: task.task_id,
        title: clean(task.title),
        who: name,
        after: [id],
        depth: 1,
      })) ?? null,
    holdsNote: own ? 'No open task is given to it.' : 'Its tasks were not read.',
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

const vetaAsk = (action: VetaAction, state: SourceState): Draft => ({
  id: `veta:${action.confirmId}`,
  origin: 'Veta',
  want: 'a yes',
  title: clean(action.say),
  question: 'Should Veta do this?',
  about: null,
  who: 'Veta',
  since: null,
  then: 'Veta does it',
  holds: null,
  holdsNote: 'She does not record what waits for it.',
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
      // An age that nobody knows counts as the oldest.
      (Date.parse(a.source.asOf ?? '') || 0) - (Date.parse(b.source.asOf ?? '') || 0),
  )[0]!;
  return {
    state: worst.source.state,
    asOf: worst.source.asOf,
    ...(names ? { reason: `Not read: ${names}.` } : {}),
  };
}

/** One read is not live for ever. Past this age it is an old copy, whatever its bridge called it. */
export const LIVE_MS = { requests: 2 * 60_000, github: 10 * 60_000 };
export const isOld = (asOf: string | null, now: number, limit: number) =>
  !(now - Date.parse(asOf ?? '') <= limit);

function requestSource({ desktop, requests, now }: AsksInput): Source {
  if (requests.example) {
    return desktop ? unknown('This app has no link to the Engine’s requests.') : SAMPLE;
  }
  return readSource(requests.read, now);
}

/** How far one answer of the Engine can be trusted: its own state and time, never those of another read. */
export function readSource(read: RequestRead<unknown> | null, now: number): Source {
  const snapshot = latest(read);
  if (!read || !snapshot) return unknown(noDataReason(read));
  const failed = read.state !== 'live' && read.state !== 'old';
  return {
    state:
      read.state === 'live' && !isOld(snapshot.fetched_at, now, LIVE_MS.requests)
        ? 'live'
        : 'stale',
    asOf: snapshot.fetched_at,
    ...(failed ? { reason: noDataReason(read) } : {}),
  };
}

function githubSource({ github, desktop, now }: AsksInput): Source {
  const { source, fetchedAt, reason } = github;
  if (source === 'sample') return desktop ? unknown(NO_LIVE_LIST) : SAMPLE;
  if (source !== 'live' && source !== 'cached') return unknown(reason ?? 'Reason not given.');
  const live = source === 'live' && !isOld(fetchedAt, now, LIVE_MS.github);
  return { state: live ? 'live' : 'stale', asOf: fetchedAt };
}

/** She says herself how far her answers can be trusted. */
function vetaSource({ client }: AsksInput['veta'], now: number): Source {
  if (client.offline) return unknown('No brain is connected to Veta.');
  if (client.feed === 'UNKNOWN') return unknown('Veta does not say where her answers come from.');
  // Her prepared actions live in this window, so a live one is as new as the window itself.
  const live = client.feed === 'LIVE';
  return {
    state: client.feed.toLowerCase() as SourceState,
    asOf: live ? new Date(now).toISOString() : null,
  };
}

/** How much work an ask is known to hold. */
export const holdsOf = (ask: Pick<Ask, 'holds'>) => ask.holds?.length ?? 0;

/** Most work known to be held first, then what waits longest. Without a time it goes last. */
export function byHold(a: Ask, b: Ask): number {
  const since = (ask: Ask) => {
    const at = Date.parse(ask.since ?? '');
    return Number.isNaN(at) ? Infinity : at;
  };
  const order = holdsOf(b) - holdsOf(a);
  if (order) return order;
  const [first, second] = [since(a), since(b)];
  return first === second ? a.id.localeCompare(b.id) : first - second;
}

const WHERE: Readonly<Record<string, readonly [wants: string, place: Place | null]>> = {
  requests: ['Drafts to start, and what is stuck', { path: '/engine/approval' }],
  gates: ['Built work that stands at its check', { path: '/engine/approval' }],
  plan: ['Tasks that are ready to send', { path: '/engine/plan' }],
  github: ['Pull requests to approve or merge', { path: '/engine/github' }],
  fleet: ['Harnesses that are signed out', { path: '/engine/fleet' }],
  veta: ['What she prepared and may not do alone', { path: '', veta: true }],
  clipping: ['Clips to review', null],
};

export function buildInbox(input: AsksInput): Inbox {
  const { desktop, now, tasks, workspaces, plan, github, harnesses, veta } = input;
  const readers: Reader[] = [];
  const asks: Ask[] = [];
  const add = (
    id: string,
    name: string,
    source: Source,
    build: () => Draft[],
    note: string | null = null,
    partial = false,
  ) => {
    const found = source.state === 'unknown' ? null : build();
    const [wants, place] = WHERE[id]!;
    readers.push({
      id,
      name,
      wants,
      place,
      source,
      asks: found?.length ?? null,
      ...(partial ? { partial } : {}),
      note: source.reason ?? note,
    });
    if (found) asks.push(...found.map((ask) => ({ ...ask, asOf: source.asOf })));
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
    Boolean(snapshot?.data.next),
  );

  const open = new Map(
    workspaces
      .filter((item) => item.status === 'open')
      .map((item) => [item.workspace_id, item.name]),
  );
  const running = tasks?.filter((task) => open.has(task.workspace_id)) ?? null;
  add('gates', 'Gates', samples(tasks !== null), () =>
    tasks!
      .filter((task) => task.gateState === 'AWAITING APPROVAL' && open.has(task.workspace_id))
      .map((task) => gateAsk(task, tasks!, open.get(task.workspace_id)!)),
  );
  add('plan', 'Plan', samples(true), () => planAsks(plan));

  const pulls = githubSource(input);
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
      .map(([id, item]) => signInAsk(id, item, running)),
  );
  const hers = vetaSource(veta, now);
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

/** All held work, each counted once although two asks can hold it. Plan has a list of its own. */
export const heldCount = (asks: readonly Ask[]) =>
  new Set(
    asks.flatMap(
      (ask) =>
        ask.holds?.map((item) => `${ask.origin === 'Plan' ? 'plan' : 'task'}:${item.id}`) ?? [],
    ),
  ).size;

/**
 * How many things wait for a decision of the owner. The one total for every screen that says
 * "needs you". Null when nothing could be read.
 */
export const needsYou = ({ asks, source }: Inbox): number | null =>
  source.state === 'unknown' ? null : asks.length;

/** True when every reader answered now and in full. Only then can "none" or "the only one" be said. */
export const isComplete = ({ readers }: Pick<Inbox, 'readers'>) =>
  readers.every(
    (reader) => reader.asks !== null && !reader.partial && reader.source.state !== 'stale',
  );

/** "6 decisions wait for you". A list that goes on after what was read may hold more. */
export const waitWords = ({ asks, readers }: Pick<Inbox, 'asks' | 'readers'>) =>
  `${readers.some((reader) => reader.partial) ? 'At least ' : ''}${plural(asks.length, 'decision waits', 'decisions wait')} for you`;

/** The five-second answer. */
export function inboxWords(inbox: Inbox): string {
  const { asks, source } = inbox;
  if (source.state === 'unknown') return 'Not known if anything waits for you.';
  const [first] = asks;
  if (!first) {
    return isComplete(inbox)
      ? 'Nothing waits for you. All work can go on.'
      : 'Nothing waits for you in what was read.';
  }
  const waits = `${waitWords(inbox)}.`;
  const held = heldCount(asks);
  if (!held) return `${waits} ${holdWords(asks)}.`;
  const tasks = asks.every((ask) => ask.holds)
    ? plural(held, 'blocked task')
    : `${plural(held, 'task')} known to wait`;
  return holdsOf(first) === held
    ? `${waits} The first one holds ${held === 1 ? '' : 'all '}${tasks}.`
    : `${waits} The first one frees ${holdsOf(first)} of ${tasks}.`;
}

/** What the queue holds, for a line of its own. What nobody records is never called none. */
export function holdWords(asks: readonly Ask[]): string {
  const most = asks[0] ? holdsOf(asks[0]) : 0;
  const sure = asks.every((ask) => ask.holds);
  if (asks.length === 1) {
    if (most) return `It holds ${plural(most, 'task')}`;
    return sure ? 'It holds no other work' : 'What it holds is not recorded';
  }
  if (most) return `The first one holds ${plural(most, 'task')}`;
  return sure ? 'None of them holds other work' : 'None is known to hold other work';
}

/** "3 h", "29 d". Null when it was not recorded or lies in the future. */
export function waited(since: string | null, now: number): string | null {
  const ms = now - Date.parse(since ?? '');
  if (Number.isNaN(ms) || ms < -60_000) return null;
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return minutes < 2880 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} d`;
}
