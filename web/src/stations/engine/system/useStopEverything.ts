import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Source } from '../../../components/deck';
import { createRequestAdapter } from '../../../requests/requestAdapter';
import type { RequestPage, RequestRow, RequestState } from '../../../requests/requestContract';
import { noDataReason } from '../../../requests/useEngineData';

const REREAD_MS = 15_000;
/** An answer older than this is no evidence for a stop. */
export const MAX_AGE_MS = 30_000;
/** Pages read before the confirm. The engine stops everything either way; this only bounds the list. */
const MAX_PAGES = 20;

const UNFINISHED: ReadonlySet<RequestState> = new Set<RequestState>(['active', 'checking', 'needs_owner']);

/** What the engine's stop-all route ends: every unfinished request, and runs that outlived theirs. */
export const willStop = (row: RequestRow) => UNFINISHED.has(row.state) || row.run_states.length > 0;

/**
 * How many of them still have runs. The engine lists the different states of the runs of a request, each once,
 * so two running runs read as one `running`: runs cannot be counted here, only requests that have some.
 */
export const withRuns = (rows: readonly RequestRow[]) => rows.filter((row) => row.run_states.length > 0).length;

const watchTab = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
};
/** False while the tab is hidden: nothing is read, timed or held then. */
export const useAwake = () => useSyncExternalStore(watchTab, () => !document.hidden);

export interface StopList {
  rows: RequestRow[];
  /** There are more than were read. */
  more: boolean;
  /** When the oldest page of it was read. */
  asOf: string;
}

/**
 * The open list against a newer read of the newest page. `changed` is true when the stop would now end a request
 * that the list does not name, or no longer end one that it does. A page that shows everything also renews the list.
 */
export function recheck(list: StopList, page: RequestPage, readAt: string): { list: StopList; changed: boolean } {
  if (!(Date.parse(readAt) > Date.parse(list.asOf))) return { list, changed: false };
  const rows = page.requests.filter(willStop);
  const now = new Set(rows.map((row) => row.request_id));
  const named = new Set(list.rows.map((row) => row.request_id));
  const read = new Set(page.requests.map((row) => row.request_id));
  const added = rows.some((row) => !named.has(row.request_id));
  const gone = list.rows.some(({ request_id: id }) => !now.has(id) && (page.next === null || read.has(id)));
  if (added || gone) return { list, changed: true };
  return { list: page.next === null ? { rows, more: false, asOf: readAt } : list, changed: false };
}

type Step = 'idle' | 'listing' | 'confirm' | 'sending';

/**
 * The guarded stop. It asks the engine through the desktop bridge (POST /engine/v1/dispatch/stop-all), the
 * one stop that this app can reach. `veta-stop` itself is a program for the machine of the runner.
 */
export function useStopEverything() {
  const [adapter] = useState(() => {
    const bridge = window.vetaosDesktop?.dispatch;
    return bridge ? createRequestAdapter(bridge, { now: Date.now, maxAgeMs: MAX_AGE_MS, retryMs: 2000 }) : null;
  });
  const [source, setSource] = useState<Source>(() => ({
    state: 'unknown',
    asOf: null,
    reason: adapter ? 'Reading the engine.' : 'No live engine: this window has no link to one.',
  }));
  const [page, setPage] = useState<RequestPage | null>(null);
  const [list, setList] = useState<StopList | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [note, setNote] = useState<string | null>(null);
  const open = useRef(true);
  const awake = useAwake();
  // Two reads can overtake each other. An answer older than the one on screen is dropped.
  const asked = useRef(0);
  const shown = useRef(0);
  // Closing the list also drops the read that was on its way for it.
  const listing = useRef(0);

  const read = useCallback(async () => {
    if (!adapter) return;
    const turn = ++asked.current;
    const answer = await adapter.list();
    if (!open.current || turn < shown.current) return;
    shown.current = turn;
    if (answer.state === 'live') {
      setSource({ state: 'live', asOf: answer.fetched_at });
      setPage(answer.data);
      return;
    }
    if (answer.state === 'old') {
      setSource({ state: 'stale', asOf: answer.fetched_at, reason: 'The last answer is too old to act on.' });
      setPage(answer.data);
      return;
    }
    const last = 'last' in answer ? answer.last : null;
    setSource(
      last
        ? { state: 'stale', asOf: last.fetched_at, reason: noDataReason(answer) }
        : { state: 'unknown', asOf: null, reason: noDataReason(answer) },
    );
    setPage(last?.data ?? null);
  }, [adapter]);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  useEffect(() => {
    if (!awake || !adapter) return;
    // The first read starts after mount, like every later one.
    const first = window.setTimeout(() => void read(), 0);
    const timer = window.setInterval(() => void read(), REREAD_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [read, awake, adapter]);

  // A read that never comes back must not leave the last answer live for ever.
  useEffect(() => {
    if (!awake || source.state !== 'live' || source.asOf === null) return;
    const { asOf } = source;
    const left = Date.parse(asOf) + MAX_AGE_MS - Date.now();
    const timer = window.setTimeout(
      // Only this answer gets old: a newer one can have come in the same moment.
      () => setSource((now) => (now === source ? { state: 'stale', asOf, reason: 'The engine has not answered since then.' } : now)),
      Math.max(0, left),
    );
    return () => window.clearTimeout(timer);
  }, [source, awake]);

  /** Reads the whole list, for the first time or again while it is open. Without a fresh one nothing is asked. */
  const prepare = useCallback(async () => {
    if (!adapter) return;
    const run = ++listing.current;
    const turn = ++asked.current;
    setStep('listing');
    setNote(null);
    const rows = new Map<string, RequestRow>();
    let before: string | null = null;
    let asOf = '';
    for (let count = 0; count < MAX_PAGES; count += 1) {
      const answer = await adapter.list(before);
      if (!open.current || run !== listing.current) return;
      if (answer.state !== 'live') {
        setStep('idle');
        setList(null);
        setNote('The engine did not answer with a fresh list. Nothing was stopped.');
        void read();
        return;
      }
      asOf ||= answer.fetched_at;
      if (count === 0 && turn >= shown.current) {
        shown.current = turn;
        setSource({ state: 'live', asOf });
        setPage(answer.data);
      }
      for (const row of answer.data.requests) if (willStop(row)) rows.set(row.request_id, row);
      before = answer.data.next;
      if (before === null) break;
    }
    setList({ rows: [...rows.values()], more: before !== null, asOf });
    setStep('confirm');
  }, [adapter, read]);

  const cancel = useCallback(() => {
    listing.current += 1;
    setStep('idle');
    setList(null);
    setNote('Cancelled. Nothing was stopped.');
  }, []);

  const confirm = useCallback(async () => {
    if (!adapter) return;
    setStep('sending');
    const reply = await adapter.stopAll();
    if (!open.current) return;
    setStep('idle');
    setList(null);
    setNote(
      reply.state === 'accepted'
        ? 'The engine accepted the stop. The list is read again.'
        : reply.state === 'rejected'
          ? `The engine refused it: ${reply.code.replaceAll('_', ' ')}.`
          : reply.state === 'denied'
            ? 'Access denied. Nothing was stopped.'
            : reply.state === 'declined'
              ? 'Cancelled. Nothing was stopped.'
              : reply.state === 'unreachable'
                ? 'The engine was not reached. Nothing was stopped.'
                : reply.state === 'unavailable'
                  ? 'The engine is not available. Nothing is proven stopped.'
                  : 'Nobody knows if it happened. Use veta-stop on the machine of the runner.',
    );
    void read();
  }, [adapter, read]);

  const live = source.state === 'live';
  // Without a live engine the list is no evidence any more, so the question goes away with it.
  if (step === 'confirm' && !live) {
    setStep('idle');
    setList(null);
    // Why stands over the button, as the reason of the panel.
    setNote('The list was closed. Nothing was stopped.');
  }
  const checked = useMemo(
    () => (list && step === 'confirm' && page && source.asOf ? recheck(list, page, source.asOf) : null),
    [list, step, page, source.asOf],
  );
  return {
    source,
    /** Why it cannot be used now, or null. */
    blocked: live ? null : (source.reason ?? 'The engine is not live.'),
    linked: adapter !== null,
    /** What would stop, as far as the newest page shows. Null when that is not known now. */
    ahead: live && page ? { rows: page.requests.filter(willStop), more: page.next !== null } : null,
    list: checked?.list ?? list,
    /** The stop would now end other requests than the open list names. */
    changed: checked?.changed ?? false,
    step,
    note,
    setNote,
    read,
    prepare,
    cancel,
    confirm,
  };
}
