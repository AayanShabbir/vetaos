import type { Source, SourceState } from '../../components/deck';
import type { LifeChecklistItem } from '../../data/life';
import type { SavantTask } from '../../data/savant';
import type { SchoolDueItem } from '../../data/school';
import type { Pull } from '../engine/github/githubContract';
import { pullKey, pullStatus } from '../engine/github/pullStatus';
import { pullPlace, schoolPlace, type Inbox, type Place } from '../inbox/asks';

/* What changed since the last visit. Only ids and states are kept, never a title or a text. */

const KEY = 'vetaos.brief.lastVisit';
/** A shorter look does not count: the page was only passed by. */
export const LOOK_MS = 5000;
/** The state of what waits for the owner, in the words of the other screens. */
export const NEEDS_YOU = 'needs you';
/** What earlier versions saved for it. */
const NEEDED = 'waits for you';

export interface Fact {
  id: string;
  module: string;
  title: string;
  state: string;
  source: SourceState;
  place: Place;
}

export interface Visit {
  at: string;
  /** State by id. */
  facts: Record<string, string>;
}

export interface Change {
  id: string;
  module: string;
  title: string;
  /** Null when it was not there. */
  from: string | null;
  to: string;
  source: SourceState;
  place: Place;
}

export interface FactsInput {
  inbox: Inbox;
  tasks: readonly SavantTask[] | null;
  pulls: readonly Pull[] | null;
  pullSource: Source;
  /** Null when it was not read. */
  school: readonly SchoolDueItem[] | null;
  life: readonly LifeChecklistItem[] | null;
}

/** What was found, and which kinds of id were read in full. A kind that was read may still have none. */
export interface Look {
  facts: Fact[];
  read: ReadonlySet<string>;
  /** When each kind was read. A sample has no time and is not in it. */
  times: ReadonlyMap<string, string | null>;
}

const ASKS: Readonly<Record<string, string>> = {
  requests: 'request',
  plan: 'plan',
  fleet: 'signin',
  veta: 'veta',
};
const KINDS = [...Object.values(ASKS), 'task', 'pull', 'school', 'life'];
const kindOf = (id: string) => id.slice(0, id.indexOf(':'));

/**
 * True when a kind was read before `last`. Such a copy is older than what is remembered, so it proves
 * nothing about what came, moved or went since. Without a known time it proves nothing either.
 */
const isBehind = (kind: string, { times }: Look, last: Visit | null) =>
  last !== null && times.has(kind) && !(Date.parse(times.get(kind) ?? '') > Date.parse(last.at));

/** True when something could not be compared. */
export const isPartial = (look: Look, last: Visit | null) =>
  KINDS.some((kind) => !look.read.has(kind) || isBehind(kind, look, last));

/** Opens the tab and picks no row: in Goals a press on a row ticks it off. */
const GOALS: Place = { path: '/life?life=goals' };

export function readLook(input: FactsInput): Look {
  const { inbox, tasks, pulls, pullSource, school, life } = input;
  const asked = inbox.readers
    .filter((reader) => ASKS[reader.id] && reader.asks !== null && !reader.partial)
    .map((reader) => ASKS[reader.id]!);
  const rest = Object.entries({ task: tasks, pull: pulls, school, life })
    .filter(([, list]) => list !== null)
    .map(([kind]) => kind);
  const times = [
    ...inbox.readers.flatMap(({ id, source }) => (ASKS[id] ? [[ASKS[id], source] as const] : [])),
    ['pull', pullSource] as const,
  ].filter(([, { state }]) => state === 'live' || state === 'stale');
  return {
    facts: readFacts(input),
    read: new Set([...asked, ...rest]),
    times: new Map(times.map(([kind, { asOf }]) => [kind, asOf])),
  };
}

function readFacts({ inbox, tasks, pulls, pullSource, school, life }: FactsInput): Fact[] {
  return [
    ...inbox.asks
      // A gate is a task and a pull request is read below; they would be told twice.
      .filter((ask) => !ask.id.startsWith('gate:') && !ask.id.startsWith('pull:'))
      .map((ask) => ({
        id: ask.id,
        module: ask.origin,
        title: ask.title,
        state: NEEDS_YOU,
        source: ask.state,
        place: ask.place,
      })),
    ...(tasks ?? []).map((task) => ({
      id: `task:${task.task_id}`,
      module: 'Engine',
      title: task.title,
      state: task.gateState === 'AWAITING APPROVAL' ? NEEDS_YOU : task.status.replace('-', ' '),
      source: 'sample' as const,
      place: {
        path: '/engine/approval',
        task: { workspaceId: task.workspace_id, id: task.task_id },
        row: `[data-testid="approval-task-${task.task_id}"]`,
      },
    })),
    ...(pulls ?? []).map((pull) => ({
      id: `pull:${pullKey(pull)}`,
      module: 'GitHub',
      title: `#${pull.number} ${pull.title.replace(/\s+/g, ' ')}`,
      state: pullStatus(pull).label.toLowerCase(),
      source: pullSource.state,
      place: pullPlace(pull),
    })),
    ...(school ?? []).map((item) => ({
      id: `school:${item.id}`,
      module: 'School',
      title: item.text,
      state: item.done ? 'done' : 'open',
      source: 'sample' as const,
      place: schoolPlace(item.id),
    })),
    ...(life ?? []).map((item) => ({
      id: `life:${item.id}`,
      module: 'Life',
      title: item.text,
      state: item.done ? 'done' : 'open',
      source: 'sample' as const,
      place: GOALS,
    })),
  ];
}

/** Moved and new facts. One that is gone cannot be named, because its title was never kept. */
export function changesSince(last: Visit, look: Look): { list: Change[]; gone: number } {
  const { facts, read } = look;
  const list = facts
    .filter((fact) => last.facts[fact.id] !== fact.state && !isBehind(kindOf(fact.id), look, last))
    .map(({ state, ...fact }): Change => ({
      ...fact,
      from: last.facts[fact.id] ?? null,
      to: state,
    }));
  const waits = (change: Change) => Number(change.to === NEEDS_YOU);
  list.sort((a, b) => waits(b) - waits(a));
  const here = new Set(facts.map((fact) => fact.id));
  const gone = Object.keys(last.facts).filter(
    (id) => !here.has(id) && read.has(kindOf(id)) && !isBehind(kindOf(id), look, last),
  ).length;
  return { list, gone };
}

/** What to keep on leaving. A module that did not answer, or only with an older copy, keeps what was known. */
export function nextVisit(now: number, look: Look, last: Visit | null): Visit {
  const { read } = look;
  const behind = (id: string) => isBehind(kindOf(id), look, last);
  const facts = look.facts.filter((fact) => !behind(fact.id));
  const kept = Object.entries(last?.facts ?? {}).filter(
    ([id]) => !read.has(kindOf(id)) || behind(id),
  );
  return {
    at: new Date(now).toISOString(),
    facts: Object.fromEntries([...kept, ...facts.map((fact) => [fact.id, fact.state] as const)]),
  };
}

export function loadVisit(): Visit | null {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return null;
    const { at, facts } = raw as Partial<Visit>;
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
    if (typeof facts !== 'object' || facts === null) return null;
    if (Object.values(facts).some((state) => typeof state !== 'string')) return null;
    const now = Object.entries(facts).map(([id, state]) => [
      id,
      state === NEEDED ? NEEDS_YOU : state,
    ]);
    return { at, facts: Object.fromEntries(now) };
  } catch {
    return null;
  }
}

export function saveVisit(visit: Visit): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(visit));
  } catch {
    // Without storage the next visit says that no earlier one is known.
  }
}
