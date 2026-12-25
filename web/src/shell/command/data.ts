import type { SavantTask } from '../../data/savant';
import { canonicalHarnessName } from '../../data/harnesses';
import type { LedgerReadResult } from '../../ledger/ledgerContract';
import type { RequestRead, Snapshot } from '../../requests/requestAdapter';
import type { RequestDetail, RequestPage } from '../../requests/requestContract';
import { latest, noDataReason } from '../../requests/useEngineData';

export type SourceState = 'live' | 'stale' | 'sample' | 'unknown';
export type Tone = 'run' | 'ok' | 'wait' | 'fail' | 'idle';

export interface Thing {
  kind: 'run' | 'request' | 'task';
  id: string;
  title: string;
  /** Null when its record does not name a tool. */
  tool: string | null;
  state: string;
  word: string;
  tone: Tone;
  /** When it started or was created, for "newest first". Null when not recorded. */
  at: number | null;
  needsOwner: boolean;
  /** The row that shows it, by its test id, and the screen that has the row. */
  row: string | null;
  /** The words that row starts with, should its test id ever change. */
  rowText?: string;
  screen: 'approval' | 'pipelines';
  workspaceId?: string;
  requestId?: string;
}

export interface Shelf {
  source: SourceState;
  /** When the source was read. Null for samples and when nothing was read. */
  readAt: string | null;
  /** Why it is unknown or old, or what the list leaves out. */
  note: string | null;
  things: Thing[];
  /** More of it is still on its way, so an empty list is not an answer yet. */
  reading?: boolean;
  /** Older records exist that were not read. */
  more?: boolean;
}

export interface CommandData {
  runs: Shelf;
  requests: Shelf;
  tasks: Shelf;
  needs: Shelf;
}

/** One read of the Engine's requests: the page, and the runs of its newest rows. */
export interface RequestsRead {
  page: RequestRead<RequestPage>;
  /** A copy kept from an earlier read is marked old. */
  details: Snapshot<RequestDetail>[];
  /** Rows whose runs could not be read. */
  unread: number;
  /** Rows whose runs were not asked for yet. */
  waiting: number;
}

/** A read counts as live for this long. */
export const MAX_AGE_MS = 30_000;

export interface DataInput {
  /** True in the desktop app. Samples are never shown there as if they were its records. */
  desktop: boolean;
  hasRequests: boolean;
  requests: RequestsRead | null;
  ledger: LedgerReadResult | null;
  /** Null when no task list is loaded. */
  tasks: readonly SavantTask[] | null;
  /** The time to measure ages against. */
  now: number;
}

const RUN_WORDS: Record<string, [word: string, tone: Tone]> = {
  queued: ['Waits to start', 'idle'],
  running: ['Running', 'run'],
  stopping: ['Stopping', 'run'],
  succeeded: ['Done', 'ok'],
  failed: ['Failed', 'fail'],
  cancelled: ['Stopped', 'idle'],
};
const REQUEST_WORDS: Record<string, [word: string, tone: Tone]> = {
  draft: ['Needs your approval', 'wait'],
  needs_owner: ['Stuck, needs you', 'wait'],
  active: ['Active', 'run'],
  checking: ['At its checks', 'run'],
  done: ['Done', 'ok'],
  stopped: ['Stopped', 'idle'],
};
const TASK_WORDS: Record<string, [word: string, tone: Tone]> = {
  done: ['Done', 'ok'],
  'in-progress': ['Running', 'run'],
  ready: ['Ready', 'idle'],
  blocked: ['Blocked', 'idle'],
  todo: ['To do', 'idle'],
};
const wordsOf = (words: Record<string, [string, Tone]>, state: string): [string, Tone] =>
  Object.hasOwn(words, state) ? words[state]! : ['State not known', 'idle'];

/** Request text comes from outside: one line, no characters that hide or turn text around. */
export const clean = (text: string) => text.replace(/\s+/g, ' ').replace(/\p{C}/gu, '').trim() || 'No title';

const time = (iso: string | undefined | null) => {
  const ms = Date.parse(iso ?? '');
  return Number.isFinite(ms) ? ms : null;
};
const newestFirst = (a: Thing, b: Thing) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || 0;
const joined = (...notes: (string | null | undefined | false)[]) => notes.filter(Boolean).join(' ') || null;
const requestCount = (n: number) => `${n} request${n === 1 ? '' : 's'}`;
const unknown = (note: string): Shelf => ({ source: 'unknown', readAt: null, note, things: [] });

const isLive = (copy: { state: string; fetched_at: string }, now: number) =>
  copy.state === 'live' && now - Date.parse(copy.fetched_at) <= MAX_AGE_MS;

function requestShelf({ desktop, hasRequests, requests, now }: DataInput): Shelf {
  if (desktop && !hasRequests) return unknown('This app has no link to the Engine’s requests.');
  const snapshot = latest(requests?.page ?? null);
  if (!requests || !snapshot) return unknown(noDataReason(requests?.page ?? null));
  const things = snapshot.data.requests.map((row): Thing => {
    // A finished report can be unchecked, and nothing unchecked may read as plain “Done”.
    const unchecked = row.state === 'done' && !row.checked;
    const [word, tone] = unchecked ? (['Not checked', 'wait'] as const) : wordsOf(REQUEST_WORDS, row.state);
    return {
      kind: 'request',
      id: row.request_id,
      title: clean(row.goal),
      tool: canonicalHarnessName(row.lead_harness),
      state: row.state,
      word,
      tone,
      at: time(row.created_at),
      needsOwner: row.state === 'draft' || row.state === 'needs_owner',
      row: `request-row-${row.request_id}`,
      rowText: clean(row.goal),
      screen: 'approval',
    };
  });
  const failed = requests.page.state !== 'live' && requests.page.state !== 'old';
  return {
    source: !desktop ? 'sample' : requests.page.state === 'live' && isLive(snapshot, now) ? 'live' : 'stale',
    more: snapshot.data.next !== null,
    readAt: desktop ? snapshot.fetched_at : null,
    note: joined(
      failed && noDataReason(requests.page),
      snapshot.data.next !== null && `Only the newest ${things.length} requests.`,
    ),
    things,
  };
}

function runShelf(input: DataInput, requests: Shelf): Shelf {
  const { requests: read, ledger, desktop, now } = input;
  const created = new Map(requests.things.map((item) => [item.id, item.at]));
  const runs = new Map<string, Thing>();
  const details = requests.source === 'unknown' ? [] : (read?.details ?? []);
  if (details.length) {
    for (const { data: request } of details) {
      for (const run of request.runs) {
        const [word, tone] = wordsOf(RUN_WORDS, run.state);
        runs.set(run.run_id, {
          kind: 'run',
          id: run.run_id,
          title: `${clean(run.kind)} for ${clean(request.goal)}`,
          tool: canonicalHarnessName(run.harness),
          state: run.state,
          word,
          tone,
          at: created.get(request.request_id) ?? null,
          needsOwner: false,
          row: `request-row-${request.request_id}`,
          rowText: clean(request.goal),
          screen: 'approval',
          requestId: request.request_id,
        });
      }
    }
  }
  const book = ledger && (ledger.state === 'live' || ledger.state === 'cached') ? ledger : null;
  for (const run of book?.runs ?? []) {
    const known = runs.get(run.run_id);
    const at = time(run.started_at);
    if (known) {
      known.at = at;
      continue;
    }
    const [word, tone] = wordsOf(RUN_WORDS, run.state);
    runs.set(run.run_id, {
      kind: 'run',
      id: run.run_id,
      title: `Command ${clean(run.command_id)}`,
      tool: null,
      state: run.state,
      word,
      tone,
      at,
      needsOwner: false,
      row: `g03-run-${run.run_id}`,
      rowText: run.run_id,
      screen: 'approval',
    });
  }
  if (requests.source === 'unknown' && !book) return unknown(requests.note ?? 'No run list was read.');
  const oldCopies = details.filter((copy) => !isLive(copy, now));
  const stale = requests.source === 'stale' || book?.state === 'cached' || oldCopies.length > 0;
  const reads = [requests.readAt, book?.fetched_at ?? null, ...(desktop ? details.map((copy) => copy.fetched_at) : [])]
    .filter((at): at is string => at !== null)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const waiting = requests.source === 'unknown' ? 0 : (read?.waiting ?? 0);
  const unread = requests.source === 'unknown' ? 0 : (read?.unread ?? 0);
  return {
    source: !desktop && !book ? 'sample' : stale ? 'stale' : 'live',
    reading: waiting > 0,
    more: requests.more,
    // The oldest of the reads is the age of the list.
    readAt: reads[0] ?? null,
    note: joined(
      desktop && !book && 'The run ledger was not read.',
      requests.source === 'unknown' && 'Requests were not read, so tools are not known.',
      waiting > 0 && `Still reading the runs of ${requestCount(waiting)}.`,
      unread > 0 && `The runs of ${requestCount(unread)} could not be read.`,
      requests.more && `Runs of requests older than the newest ${requests.things.length} are missing here, unless the ledger has them.`,
    ),
    things: [...runs.values()].sort(newestFirst),
  };
}

function taskShelf(tasks: DataInput['tasks']): Shelf {
  if (!tasks) return unknown('Live tasks are not read yet.');
  return {
    source: 'sample',
    readAt: null,
    note: null,
    things: tasks.map((task): Thing => {
      const waits = task.gateState === 'AWAITING APPROVAL';
      const [word, tone] = waits ? (['Needs your approval', 'wait'] as const) : wordsOf(TASK_WORDS, task.status);
      return {
        kind: 'task',
        id: task.task_id,
        title: clean(task.title),
        tool: canonicalHarnessName(task.harness),
        state: task.status,
        word,
        tone,
        at: time(task.created_at),
        needsOwner: waits,
        row: null,
        screen: 'pipelines',
        workspaceId: task.workspace_id,
      };
    }),
  };
}

/**
 * What needs the owner, for the command line, the palette and the key `n`. This is the only place in the shell that
 * decides it: when `needsYou()` of the Overview is joined, only the return below changes.
 */
function needsOf(requests: Shelf, tasks: Shelf): Shelf {
  // Sample gates join only when everything is a sample, so a sample never sends the owner anywhere for real.
  const gates =
    requests.source === 'sample'
      ? tasks.things
          .filter((task) => task.needsOwner)
          .map((task): Thing => ({ ...task, screen: 'approval', row: `approval-task-${task.id}`, rowText: task.title }))
      : [];
  return { ...requests, things: [...requests.things.filter((item) => item.needsOwner), ...gates] };
}

export function buildData(input: DataInput): CommandData {
  const requests = requestShelf(input);
  const tasks = taskShelf(input.tasks);
  return {
    requests,
    runs: runShelf(input, requests),
    tasks,
    needs: needsOf(requests, tasks),
  };
}
