import type { LedgerReadResult } from '../../../ledger/ledgerContract';
import type { LedgerReadStatus } from '../../../ledger/ledgerStore';
import { loadFilter, type Grid, type Question, type StreamFilter } from './filter';
import { CALL, DONE, FAILED, ledgerLines, sameLine, STATE, WAITS, type StreamLine, type StreamNames } from './lines';
import { SAMPLE_LINES, SAMPLE_SPAN, SAMPLE_TOOLS, sampleSession } from './streamSample';

export type Feed = 'sample' | 'ledger';
export type LanesBy = 'tool' | 'run';
export type Span = '10m' | '1h' | 'all';
/** What a run or a tool is doing at the end of the lines. */
export type Doing = 'running' | 'waits' | 'quiet';

export interface StreamState {
  feed: Feed;
  /** The owner chose the feed. Until then it follows the ledger. */
  picked: boolean;
  loading: boolean;
  lines: readonly StreamLine[];
  names: StreamNames;
  /** Every line that came in, also during a pause. */
  count: number;
  /** Lines before this one are on the screen. It stands still during a pause. */
  until: number;
  question: Question;
  /** Places of the lines that match and are on the screen. */
  hits: Uint32Array;
  /** New lines that match and wait for the end of the pause. */
  held: number;
  /** When the pause began. Null when it runs. */
  pausedAt: number | null;
  /** End of the time shown, counted in whole seconds while it runs. */
  now: number;
  /** What each run does, as far as the lines on the screen say. */
  doing: readonly Doing[];
  /** The line that began it: the last call or question of each run. -1 when there is none. */
  since: readonly number[];
  /** Places of the failures that match, oldest first. */
  failures: readonly number[];
  /** Failures that no later success of the same tool in the same run has got past. */
  open: ReadonlySet<number>;
  by: LanesBy;
  span: Span;
  /** The chosen lines, from where the choice began to where it ended. */
  chosen: { from: number; to: number } | null;
  /** The log stays at the newest line. */
  follow: boolean;
  /** Counts up when the log has to bring the chosen line into view. */
  shown: number;
  /** A line to bring into view without choosing it. */
  look: number | null;
  /** The ledger read that is on the screen. A pause holds it while newer ones come in. */
  read: LedgerReadResult | null;
  filter: { made: StreamFilter['made']; reason: string | null; spent: number } | null;
}

interface Reel {
  lines: StreamLine[];
  names: StreamNames;
  filter: StreamFilter;
  reason: string | null;
}

const NO_HITS = new Uint32Array();
const NO_NAMES: StreamNames = { runs: [], tools: [] };
const ANY: Question = { tools: null, runs: null, kinds: null, text: '' };
/** How many lines are made or taken in one turn, so that the page can draw in between. */
const TURN = 5000;
const TICK_MS = 250;

/** First place in `sorted` with a value of at least `value`. */
export function placeOf(sorted: ArrayLike<number>, value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function isAny({ tools, runs, kinds, text }: Question): boolean {
  return !tools && !runs && !kinds && !text;
}

const without = (set: ReadonlySet<number> | null, one: number): ReadonlySet<number> | null => {
  const next = new Set(set);
  if (!next.delete(one)) next.add(one);
  return next.size ? next : null;
};

/** First and last place, in the lines that match, of what a copy takes: the choice, or all. */
export function pickedPlaces({ chosen, hits }: Pick<StreamState, 'chosen' | 'hits'>): readonly [number, number] {
  if (!chosen) return [0, hits.length];
  return [placeOf(hits, Math.min(chosen.from, chosen.to)), placeOf(hits, Math.max(chosen.from, chosen.to) + 1)];
}

interface Told {
  state: Doing[];
  since: number[];
  /** Open failures of one tool in one run. */
  failed: Map<number, number[]>;
  open: ReadonlySet<number>;
  read: number;
}
const nothingTold = (): Told => ({ state: [], since: [], failed: new Map(), open: new Set(), read: 0 });

/** Whether two results are one read. Only its age makes a new object of a read, and two reads can fall in one second. */
export const sameRead = (a: LedgerReadResult | null, b: LedgerReadResult | null) =>
  a === b || (a !== null && b !== null && 'runs' in a && 'runs' in b && a.runs === b.runs);

const readTime = (result: LedgerReadResult | null) => (result && 'runs' in result ? Date.parse(result.fetched_at) : null);

export type StreamStore = ReturnType<typeof createStreamStore>;

/**
 * All lines and what the owner asks of them. The lines only ever grow. A pause moves no line and
 * drops none: it only holds back the end of what the screen shows.
 */
export function createStreamStore({ sampleLines = SAMPLE_LINES } = {}) {
  let state: StreamState = {
    feed: 'sample',
    picked: false,
    loading: true,
    lines: [],
    names: NO_NAMES,
    count: 0,
    until: 0,
    question: ANY,
    hits: NO_HITS,
    held: 0,
    pausedAt: null,
    now: Date.now(),
    doing: [],
    since: [],
    failures: [],
    open: new Set(),
    by: 'run',
    span: 'all',
    chosen: null,
    follow: true,
    shown: 0,
    look: null,
    read: null,
    filter: null,
  };
  const listeners = new Set<() => void>();
  const reels: Partial<Record<Feed, Reel>> = {};
  let session: { run: () => Timed; take: () => void; names: () => StreamNames } | null = null;
  let allHits: Uint32Array = NO_HITS;
  let told = nothingTold();
  /** The failures among the first `seen` lines that match. */
  let failures: { places: number[]; seen: number } = { places: [], seen: 0 };
  let ledger: { status: LedgerReadStatus; result: LedgerReadResult | null } = { status: 'idle', result: null };
  let ledgerShown: LedgerReadResult | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isOpen = false;
  /** Counts the fills, so that one left behind by a closed screen stops. */
  let fills = 0;

  const set = (next: Partial<StreamState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };
  const reel = () => reels[state.feed];

  /** Reads what the runs do, and what is still broken, from the lines that are new on the screen. */
  function follow(lines: readonly StreamLine[], until: number, { runs }: StreamNames) {
    if (until < told.read) told = nothingTold();
    const next = { ...told, state: [...told.state], since: [...told.since], read: until };
    while (next.state.length < runs.length) {
      next.state.push('quiet');
      next.since.push(-1);
    }
    let changed = false;
    for (let index = told.read; index < until; index += 1) {
      const { run, tool, kind } = lines[index]!;
      if (kind === CALL) next.state[run] = 'running';
      else if (kind === WAITS) next.state[run] = 'waits';
      else if (kind === DONE || kind === FAILED || kind === STATE) next.state[run] = 'quiet';
      if (kind === CALL || kind === WAITS) next.since[run] = index;
      if (kind !== DONE && kind !== FAILED) continue;
      const work = (runs[run]?.work ?? run) * 256 + tool;
      if (kind === FAILED) next.failed.set(work, [...(next.failed.get(work) ?? []), index]);
      else if (!next.failed.delete(work)) continue;
      changed = true;
    }
    if (changed) next.open = new Set([...next.failed.values()].flat());
    told = next;
  }

  /** Runs the filter from line `from` on, and shows what is not held back by a pause. */
  function ask(from: number, more: Partial<StreamState> = {}) {
    const { question, pausedAt, until: stood, chosen } = { ...state, ...more };
    const now = reel();
    if (!now) return set(more);
    const began = performance.now();
    // A copy: the filter's own memory can move when it takes in more lines.
    allHits = now.filter.find(question, from).slice();
    const spent = performance.now() - began;
    const count = now.lines.length;
    const until = pausedAt === null ? count : Math.min(stood, count);
    follow(now.lines, until, now.names);
    const seen = until === count ? allHits.length : placeOf(allHits, until);
    if (from === 0 || seen < failures.seen) failures = { places: [], seen: 0 };
    const fresh: number[] = [];
    for (let place = failures.seen; place < seen; place += 1) if (now.lines[allHits[place]!]!.kind === FAILED) fresh.push(allHits[place]!);
    failures = { places: fresh.length ? [...failures.places, ...fresh] : failures.places, seen };
    set({
      ...more,
      lines: now.lines,
      names: now.names,
      count,
      until,
      hits: allHits.subarray(0, seen),
      held: allHits.length - seen,
      doing: told.state,
      since: told.since,
      failures: failures.places,
      open: told.open,
      // A line that the filter leaves out is no longer chosen: nothing on the screen would show it.
      chosen: chosen && allHits[placeOf(allHits, chosen.to)] === chosen.to ? chosen : null,
      filter: { made: now.filter.made, reason: now.reason, spent: from ? (state.filter?.spent ?? spent) : spent },
    });
  }

  type Timed = Omit<StreamLine, 'at'> & { after: number };

  async function fill() {
    fills += 1;
    const mine = fills;
    const { filter, reason } = await loadFilter();
    if (mine !== fills) return;
    const made = sampleSession();
    const zero = Date.now() - Math.round((SAMPLE_SPAN * sampleLines) / SAMPLE_LINES);
    let ahead = made.next();
    // The first line past the end is the first one that comes in live.
    session = {
      run: () => ahead,
      take: () => {
        ahead = made.next();
      },
      names: () => ({ runs: [...made.runs], tools: SAMPLE_TOOLS }),
    };
    const lines: StreamLine[] = [];
    const names = () => ({ runs: made.runs, tools: SAMPLE_TOOLS });
    const turn = () => {
      const from = lines.length;
      while (lines.length < Math.min(sampleLines, from + TURN)) lines.push(take(zero));
      filter.push(lines.slice(from), names());
      if (lines.length < sampleLines) {
        timer = setTimeout(turn, 0);
        return;
      }
      reels.sample = { lines, names: session!.names(), filter, reason };
      start = zero;
      if (state.feed === 'sample') {
        allHits = NO_HITS;
        // A pause that began while the lines were read holds from here on.
        ask(0, { loading: false, now: Date.now(), until: lines.length });
      }
      timer = null;
      wake(TICK_MS);
    };
    turn();
  }

  let start = 0;
  function take(zero: number): StreamLine {
    const { after, ...line } = session!.run();
    session!.take();
    return { ...line, at: zero + Math.round(after) };
  }

  /** The sample is the only feed that moves by itself. It rests while nobody can see it. */
  function wake(after: number) {
    if (timer || !isOpen || document.hidden || state.feed !== 'sample' || !reels.sample) return;
    timer = setTimeout(tick, after);
  }

  /** Takes in what is due. After a while on another tab that can be a lot, so it goes in turns. */
  function tick() {
    timer = null;
    const sample = reels.sample;
    let more = false;
    if (sample && session) {
      const now = Date.now();
      const from = sample.lines.length;
      while (sample.lines.length < from + TURN && start + session.run().after <= now) sample.lines.push(take(start));
      const fresh = sample.lines.length - from;
      more = fresh === TURN;
      if (fresh) {
        if (session.names().runs.length !== sample.names.runs.length) sample.names = session.names();
        sample.filter.push(sample.lines.slice(from), sample.names);
      }
      const second = Math.floor(now / 1000) * 1000;
      const beat = state.pausedAt === null && second !== state.now ? { now: second } : {};
      if (state.feed !== 'sample') return;
      if (fresh) ask(from, beat);
      else if ('now' in beat) set(beat);
    }
    wake(more ? 0 : TICK_MS);
  }

  /** Puts the newest ledger read on the screen, unless a pause holds the old one. */
  async function showLedger() {
    const { result } = ledger;
    const runs = result && 'runs' in result ? result.runs : [];
    if (state.pausedAt !== null && reels.ledger?.lines.length) return;
    // The ledger says nothing about the time after it was read, so its clock stands there.
    const at = { read: result, now: readTime(result) ?? Date.now() };
    if (ledgerShown === result && reels.ledger) return ask(0, at);
    ledgerShown = result;
    const { filter, reason } = await loadFilter();
    if (ledgerShown !== result) return;
    const { lines, names } = ledgerLines(runs);
    filter.push(lines, names);
    const old = reels.ledger;
    reels.ledger = { lines, names, filter, reason };
    if (state.feed !== 'ledger') return;
    told = nothingTold();
    // The same places mean other runs and lines in a new read, so the filter and the choice go by name.
    const move = (place: number) => (old?.lines[place] ? sameLine(old.lines[place], old.names, lines, names) : -1);
    const from = state.chosen ? move(state.chosen.from) : -1;
    const to = state.chosen ? move(state.chosen.to) : -1;
    const kept = [...(state.question.runs ?? [])].map((run) => names.runs.findIndex(({ name }) => name === old?.names.runs[run]?.name)).filter((run) => run >= 0);
    ask(0, {
      ...at,
      loading: false,
      // With no line there is nothing to hold, and a pause would only hide the read that brings the first one.
      pausedAt: lines.length ? state.pausedAt : null,
      until: lines.length,
      question: { ...state.question, runs: kept.length ? new Set(kept) : null },
      chosen: from >= 0 && to >= 0 ? { from, to } : null,
    });
  }

  function setFeed(feed: Feed, picked: boolean) {
    if (feed === state.feed) {
      if (picked !== state.picked) set({ picked });
      return;
    }
    told = nothingTold();
    allHits = NO_HITS;
    if (timer && reels.sample) {
      clearTimeout(timer);
      timer = null;
    }
    set({
      feed,
      picked,
      loading: !reels[feed],
      lines: [],
      names: NO_NAMES,
      count: 0,
      until: 0,
      hits: NO_HITS,
      held: 0,
      // Runs, tools and types of one feed mean nothing in the other.
      question: { ...ANY, text: state.question.text },
      pausedAt: null,
      chosen: null,
      look: null,
      follow: true,
      doing: [],
      since: [],
      failures: [],
      open: new Set(),
    });
    if (feed === 'ledger') return void showLedger();
    ask(0, { loading: !reels.sample, now: Math.floor(Date.now() / 1000) * 1000 });
    wake(0);
  }

  const goTo = (line: number) => set({ chosen: { from: line, to: line }, follow: false, look: null, shown: state.shown + 1 });

  /** The first failure on the screen after line `after`, or null. */
  function failureAfter(after: number): number | null {
    return state.failures[placeOf(state.failures, after + 1)] ?? null;
  }

  /** The place in the lines that match of the first one at or after a time. */
  function placeOfTime(at: number): number {
    const { hits, lines } = state;
    let low = 0;
    let high = hits.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (lines[hits[middle]!]!.at < at) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  const question = (next: Partial<Question>) =>
    ask(0, { question: { ...state.question, ...next }, shown: state.shown + (state.chosen ? 1 : 0) });

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Lines come in while the screen is open. What was due in between is taken in on the way back. */
    open() {
      isOpen = true;
      if (reels.sample) wake(0);
      else void fill();
      const onSight = () => {
        if (!document.hidden) return wake(0);
        // The first fill has an end, so it goes on. The ticks do not.
        if (timer && reels.sample) {
          clearTimeout(timer);
          timer = null;
        }
      };
      document.addEventListener('visibilitychange', onSight);
      return () => {
        document.removeEventListener('visibilitychange', onSight);
        isOpen = false;
        fills += 1;
        if (timer) clearTimeout(timer);
        timer = null;
      };
    },
    readLedger(status: LedgerReadStatus, result: LedgerReadResult | null) {
      ledger = { status, result };
      const known = result !== null && 'runs' in result && result.runs.length > 0;
      // It goes to the ledger by itself, never back: a source that breaks must not turn into a sample.
      if (!state.picked && known) setFeed('ledger', false);
      if (state.feed === 'ledger' && ledgerShown !== result) void showLedger();
    },
    pickFeed: (feed: Feed) => setFeed(feed, true),
    search: (text: string) => question({ text }),
    toggleKind: (kind: number) => question({ kinds: without(state.question.kinds, kind) }),
    toggleTool: (tool: number) => question({ tools: without(state.question.tools, tool) }),
    toggleRun: (run: number) => question({ runs: without(state.question.runs, run) }),
    onlyRun: (run: number) => question({ runs: new Set([run]) }),
    clear: () => question(ANY),
    setBy: (by: LanesBy) => set({ by }),
    setSpan: (span: Span) => set({ span }),
    pause() {
      if (state.pausedAt === null) return set({ pausedAt: Date.now() });
      if (state.feed === 'ledger' && ledgerShown !== ledger.result) {
        set({ pausedAt: null });
        return void showLedger();
      }
      ask(state.count, { pausedAt: null, ...(state.feed === 'sample' ? { now: Math.floor(Date.now() / 1000) * 1000 } : {}) });
    },
    setFollow: (follow: boolean) => {
      if (follow !== state.follow) set({ follow });
    },
    newest: () => set({ follow: true, shown: state.shown + 1, chosen: null, look: null }),
    choose(line: number, extend: boolean) {
      set({ chosen: { from: extend && state.chosen ? state.chosen.from : line, to: line }, follow: false, look: null });
    },
    goTo,
    failureAfter,
    /**
     * The line that stands for a piece of time: an open failure, else a failure, else the first line.
     * Null when no line that matches is in it.
     */
    lineIn(from: number, to: number, fits: (line: StreamLine) => boolean = () => true): number | null {
      const { hits, lines, open } = state;
      let first: number | null = null;
      let failed: number | null = null;
      for (let place = placeOfTime(from); place < hits.length && lines[hits[place]!]!.at < to; place += 1) {
        const index = hits[place]!;
        if (!fits(lines[index]!)) continue;
        if (open.has(index)) return index;
        if (lines[index]!.kind === FAILED) failed ??= index;
        first ??= index;
      }
      return failed ?? first;
    },
    /** Brings a time into view and chooses nothing. */
    lookAt(at: number) {
      const look = state.hits[Math.min(placeOfTime(at), state.hits.length - 1)];
      if (look !== undefined) set({ chosen: null, look, follow: false, shown: state.shown + 1 });
    },
    /** Leaves out what a pause holds back. */
    grid: (grid: Omit<Grid, 'until'>) => reel()?.filter.grid({ ...grid, until: state.until }) ?? null,
    /** The lines that a copy takes: the chosen ones that match, or all that match. */
    copied(): StreamLine[] {
      const { hits, lines } = state;
      return Array.from(hits.subarray(...pickedPlaces(state)), (place) => lines[place]!);
    },
  };
}
