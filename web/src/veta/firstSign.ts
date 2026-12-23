/* M0 "first sign of life": three true lines from the Engine's request records. Plain rules, no model. */

/** The part of a GET /engine/v1/requests row used here. */
export interface EngineRequest {
  request_id: string;
  state: string;
  reason: string | null;
  goal: string;
  created_at: string;
  /** States of the runs that may still be alive. A run that is proven dead is not in it. */
  run_states: string[];
}

export interface Source {
  /** Did the latest read of the Engine succeed? */
  readable: boolean;
  /**
   * Local time (ms) the read that brought these records was sent, or null when none ever succeeded.
   * Not the arrival time: a slow answer can arrive last and still be the older one.
   */
  fetchedAt: number | null;
  /** The Engine has older requests that are not in the records (`next` was set). */
  more: boolean;
}

/**
 * What the owner saw last time. The Engine's rows carry no "changed at" time, so change is found
 * by comparing states, which also makes it immune to a clock change.
 * shortcut: a request that moved and came back between two looks is not noticed, use the event log in M1.
 */
export interface Look {
  /** The `fetchedAt` of the copy that was shown. */
  at: number;
  /** Creation time of the oldest request seen when that look was only a partial page, else null. */
  cutoff: number | null;
  states: [id: string, state: string][];
}

export interface Line {
  text: string;
  /** The requests this line speaks about; empty when it says there are none. */
  ids: string[];
}

const FRESH_MS = 60_000;
const GOAL_CHARS = 60;

const REASONS = new Map([
  ['same_failure', 'the same check failure came back after a repair'],
  ['repair_limit', 'it used up its repair rounds'],
  ['no_runs_left', 'it has no runs left'],
  ['lead_harness_unknown', 'the Engine no longer knows its lead agent'],
  ['no_sources', 'its report did not name a source for every fact'],
  ['sources_not_found', 'the reviewer could not open some of its sources'],
  ['lead_failed', 'its lead run did not succeed'],
  ['unknown_run', 'the Engine lost track of one of its runs'],
  ['no_patch', 'its run delivered no change'],
  ['check_error', 'the check itself broke'],
  ['check_patch_mismatch', 'the checked change is not the delivered one'],
  ['no_reviewer', 'no reviewer was available'],
  ['tests_changed', 'the change touched the tests'],
  ['untested_code', 'the change touched code that no check runs'],
  ['review_error', 'the review itself broke'],
  ['review_invalid', 'the review answer could not be read'],
  ['review_patch_mismatch', 'the reviewed change is not the delivered one'],
]);

const UNKNOWN_STATE = 'unknown state';
const KNOWN_STATES = ['done', 'needs_owner', 'stopped', 'draft', 'active', 'checking'];

/** [what one does, what many do], in the order they are said. */
type Wording = Record<string, [one: string, many: string]>;

const CHANGED: Wording = {
  done: ['finished', 'finished'],
  needs_owner: ['got stuck', 'got stuck'],
  stopped: ['was stopped', 'were stopped'],
  draft: ['was drafted', 'were drafted'],
  active: ['became active', 'became active'],
  checking: ['moved to its checks', 'moved to their checks'],
  [UNKNOWN_STATE]: ['changed to a state I don’t know', 'changed to a state I don’t know'],
  gone: ['is no longer listed', 'are no longer listed'],
};
const RUNNING: Wording = {
  running: ['is running', 'are running'],
  stopping: ['is still stopping', 'are still stopping'],
  queued: ['is waiting to start', 'are waiting to start'],
  active: ['is active, but I can’t see a run working on it', 'are active, but I can’t see a run working on them'],
  checking: ['is at its checks', 'are at their checks'],
};
const LOST: Wording = {
  lost: [
    'has a run the Engine lost track of, so it may still be running',
    'have runs the Engine lost track of, so they may still be running',
  ],
};
const NEEDS: Wording = {
  needs_owner: ['is stuck and needs you', 'are stuck and need you'],
  draft: ['is waiting for your approval', 'are waiting for your approval'],
};

const requests = (n: number) => `${n} request${n === 1 ? '' : 's'}`;

/** Request text is untrusted data: one short quoted line that cannot close its own quotes. */
function title(goal: string): string {
  const clean = goal
    .replace(/\s+/g, ' ')
    .replace(/\p{C}/gu, '')
    .replace(/["„\p{Pi}\p{Pf}]/gu, "'")
    .trim();
  if (!clean) return 'A request with no title';
  const chars = Array.from(clean);
  return `“${chars.length > GOAL_CHARS ? `${chars.slice(0, GOAL_CHARS - 1).join('')}…` : clean}”`;
}

interface Item {
  key: string;
  id: string;
  /** Null for a request that is no longer listed: its text is not known. */
  goal: string | null;
}

/** "“X” finished" / "2 requests finished" / "3 requests changed: 2 finished and 1 was stopped". */
function tell(items: Item[], wording: Wording, summary: string): string {
  const parts = Object.entries(wording)
    .map(([key, [one, many]]) => ({ n: items.filter((item) => item.key === key).length, one, many }))
    .filter((part) => part.n > 0);
  const [first] = parts;
  if (!first) return '';
  if (parts.length === 1) {
    const goal = items.length === 1 ? items[0]!.goal : null;
    const subject = goal === null ? requests(first.n) : title(goal);
    return `${subject} ${first.n === 1 ? first.one : first.many}`;
  }
  const said = parts.map(({ n, one, many }) => `${n} ${n === 1 ? one : many}`);
  return `${requests(items.length)} ${summary}: ${said.slice(0, -1).join(', ')} and ${said.at(-1)}`;
}

/**
 * Is this copy older than the one the last look was based on (another window, a late answer)?
 * A look from well after `now` means the clock was set back, so a fresh copy is still the newer one.
 * shortcut: a clock set back by under a minute reads as an older copy until that time has passed,
 * use the Engine's own event number in M1.
 */
function isOlderCopy(look: Look, now: number, source: Source): boolean {
  if (source.fetchedAt === null || source.fetchedAt >= look.at) return false;
  return !(isFresh(source, now) && look.at - now > FRESH_MS);
}

function changedLine(records: EngineRequest[], look: Look | null, now: number, source: Source): Line {
  if (!look) {
    const listed = records.length ? requests(records.length) : 'no requests';
    return {
      text: `I have no earlier look to compare with. The Engine lists ${listed}.`,
      ids: records.map((r) => r.request_id),
    };
  }
  if (isOlderCopy(look, now, source)) {
    return { text: 'I can’t tell if this is newer than your last look, so I don’t know what changed.', ids: [] };
  }
  const before = new Map(look.states);
  const listed = new Set(records.map((r) => r.request_id));
  const outside = records.filter(
    (r) => !before.has(r.request_id) && look.cutoff !== null && Date.parse(r.created_at) <= look.cutoff,
  );
  const items: Item[] = records
    .filter((r) => before.get(r.request_id) !== r.state && !outside.includes(r))
    .map((r) => ({ key: KNOWN_STATES.includes(r.state) ? r.state : UNKNOWN_STATE, id: r.request_id, goal: r.goal }));
  // On a partial page a missing request may simply be further back.
  if (!source.more) {
    for (const id of before.keys()) if (!listed.has(id)) items.push({ key: 'gone', id, goal: null });
  }
  const ids = [...items.map((item) => item.id), ...outside.map((r) => r.request_id)];
  const unseen = `${requests(outside.length)} ${outside.length === 1 ? 'was' : 'were'} outside your last look.`;
  if (items.length) {
    const text = `Since you last looked, ${tell(items, CHANGED, 'changed')}.`;
    return { text: outside.length ? `${text} ${unseen}` : text, ids };
  }
  if (outside.length) return { text: `No change that I can see, but ${unseen}`, ids };
  return {
    text: records.length ? 'Every request is where it was when you last looked.' : 'There are still no requests.',
    ids,
  };
}

/**
 * How a request shows in the running line, or null when nothing in its record says work goes on.
 * "active" only means approved, and an ended request can still have a run that is stopping: runs decide.
 */
function progressKey({ state, reason, run_states }: EngineRequest): string | null {
  if (state === 'checking') return state;
  const has = (runState: string) => run_states.includes(runState);
  if (has('running')) return 'running';
  if (has('stopping')) return 'stopping';
  if (state === 'active') return has('queued') ? 'queued' : 'active';
  return has('unknown') || reason === 'unknown_run' ? 'lost' : null;
}

function stateLine(items: Item[], odd: EngineRequest[], text: string): Line {
  const oddText = ` ${requests(odd.length)} ${odd.length === 1 ? 'has' : 'have'} a state I don’t know.`;
  return {
    text: odd.length ? text + oddText : text,
    ids: [...new Set([...items.map((item) => item.id), ...odd.map((r) => r.request_id)])],
  };
}

function runningLine(records: EngineRequest[], odd: EngineRequest[]): Line {
  const items = records.flatMap((r): Item[] => {
    const key = progressKey(r);
    return key ? [{ key, id: r.request_id, goal: r.goal }] : [];
  });
  const lost = items.filter((item) => item.key === 'lost');
  const going = items.filter((item) => item.key !== 'lost');
  const said = [tell(going, RUNNING, 'are in progress'), tell(lost, LOST, '')].filter(Boolean);
  return stateLine([...going, ...lost], odd, `${said.join('. ') || 'No request is in progress'}.`);
}

function needsLine(records: EngineRequest[], odd: EngineRequest[]): Line {
  const waiting = records.filter((r) => r.state === 'needs_owner' || r.state === 'draft');
  const items = waiting.map((r) => ({ key: r.state, id: r.request_id, goal: r.goal }));
  let text = tell(items, NEEDS, 'need you') || 'No request needs you';
  const [only] = waiting;
  if (waiting.length === 1 && only!.state === 'needs_owner') {
    text += only!.reason
      ? `: ${REASONS.get(only!.reason) ?? 'the Engine gave a reason I don’t know'}`
      : ': the Engine gave no reason';
  }
  return stateLine(items, odd, `${text}.`);
}

function age(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'under a minute';
  const [n, unit] =
    minutes < 60 ? [minutes, 'minute'] : minutes < 1440 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 1440), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

function isFresh(source: Source, now: number): boolean {
  return source.readable && source.fetchedAt !== null && Math.abs(now - source.fetchedAt) <= FRESH_MS;
}

/** What changed, what is running, what needs you. Times are local milliseconds. */
export function firstSign(
  records: EngineRequest[],
  lastLook: Look | null,
  now: number,
  source: Source,
): [changed: Line, running: Line, needsYou: Line] {
  if (source.fetchedAt === null) {
    const why = source.readable ? 'I have nothing from the Engine yet' : 'I can’t read the Engine';
    return [
      { text: `${why}, so I don’t know what changed.`, ids: [] },
      { text: 'I don’t know what is running.', ids: [] },
      { text: 'I don’t know if anything needs you.', ids: [] },
    ];
  }
  const unique = [...new Map(records.map((r) => [r.request_id, r])).values()];
  const odd = unique.filter((r) => !KNOWN_STATES.includes(r.state));
  const fresh = isFresh(source, now);
  const elapsed = now - source.fetchedAt;
  let prefix = '';
  if (!fresh) {
    const old = elapsed < -FRESH_MS ? 'old, and I can’t tell how old' : `${age(elapsed)} old`;
    prefix = source.readable ? `This is ${old}: ` : `I can’t read the Engine; this is ${old}: `;
  }
  if (source.more) prefix += `Newest ${requests(unique.length)} only: `;
  const say = (line: Line): Line => ({ ...line, text: prefix + line.text });
  return [
    say(changedLine(unique, lastLook, now, source)),
    say(runningLine(unique, odd)),
    say(needsLine(unique, odd)),
  ];
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function readRequest(row: unknown): EngineRequest | null {
  if (!isObject(row)) return null;
  const { request_id, state, reason, goal, created_at, run_states } = row;
  if (typeof request_id !== 'string' || typeof state !== 'string' || typeof goal !== 'string') return null;
  if (typeof created_at !== 'string' || Number.isNaN(Date.parse(created_at))) return null;
  if (reason !== null && typeof reason !== 'string') return null;
  if (!Array.isArray(run_states) || !run_states.every((s): s is string => typeof s === 'string')) return null;
  return { request_id, state, reason, goal, created_at, run_states };
}

/** Checks a GET /engine/v1/requests answer. Null means: treat the Engine as not readable. */
export function readRequests(body: unknown): { records: EngineRequest[]; more: boolean } | null {
  if (!isObject(body) || !Array.isArray(body.requests)) return null;
  const records = body.requests.map(readRequest);
  // One bad row spoils every count, so the whole answer is refused.
  if (!records.every((r) => r !== null)) return null;
  return { records, more: typeof body.next === 'string' };
}

/**
 * The look to save after the lines were shown. Null means keep the earlier look: the data was not fresh,
 * or `lastLook` (load it again just before saving, another window may have written) came from a newer copy.
 */
export function lookOf(records: EngineRequest[], lastLook: Look | null, now: number, source: Source): Look | null {
  if (source.fetchedAt === null || !isFresh(source, now)) return null;
  if (lastLook && isOlderCopy(lastLook, now, source)) return null;
  return {
    at: source.fetchedAt,
    cutoff: source.more && records.length ? Math.min(...records.map((r) => Date.parse(r.created_at))) : null,
    states: records.map((r) => [r.request_id, r.state]),
  };
}

const storageKey = (workspaceId: string) => `vetaos.veta.lastLook.${workspaceId}`;

function isLook(value: unknown): value is Look {
  return (
    isObject(value) &&
    Number.isFinite(value.at) &&
    (value.cutoff === null || Number.isFinite(value.cutoff)) &&
    Array.isArray(value.states) &&
    value.states.every(
      (pair) => Array.isArray(pair) && pair.length === 2 && pair.every((part) => typeof part === 'string'),
    )
  );
}

/** Null when there is no earlier look, or it is damaged or blocked. */
export function loadLook(workspaceId: string, storage?: Pick<Storage, 'getItem'>): Look | null {
  try {
    const value: unknown = JSON.parse((storage ?? window.localStorage).getItem(storageKey(workspaceId)) ?? 'null');
    return isLook(value) ? value : null;
  } catch {
    return null;
  }
}

/** Stores ids and states only, never request text. False when the browser refused. */
export function saveLook(workspaceId: string, look: Look, storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    (storage ?? window.localStorage).setItem(storageKey(workspaceId), JSON.stringify(look));
    return true;
  } catch {
    return false;
  }
}
