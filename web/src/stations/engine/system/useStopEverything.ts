import { useCallback, useEffect, useRef, useState } from 'react';
import type { Source } from '../../../components/deck';
import { createRequestAdapter } from '../../../requests/requestAdapter';
import type { RequestPage, RequestRow, RequestState } from '../../../requests/requestContract';
import { noDataReason } from '../../../requests/useEngineData';

const REREAD_MS = 15_000;
const MAX_AGE_MS = 30_000;
/** Pages read before the confirm. The engine stops everything either way; this only bounds the list. */
const MAX_PAGES = 20;

const UNFINISHED: ReadonlySet<RequestState> = new Set<RequestState>(['active', 'checking', 'needs_owner']);

/** What the engine's stop-all route ends: every unfinished request, and runs that outlived theirs. */
export const willStop = (row: RequestRow) => UNFINISHED.has(row.state) || row.run_states.length > 0;

/** The runs that take one of the places the engine has. A queued run takes none. */
const working = (rows: readonly RequestRow[]) =>
  rows.flatMap((row) => row.run_states).filter((state) => state !== 'queued').length;

export interface StopList {
  rows: RequestRow[];
  /** There are more than were read. */
  more: boolean;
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

  const read = useCallback(async () => {
    if (!adapter) return false;
    const answer = await adapter.list();
    if (!open.current) return false;
    if (answer.state === 'live') {
      setSource({ state: 'live', asOf: answer.fetched_at });
      setPage(answer.data);
      return true;
    }
    if (answer.state === 'old') {
      setSource({ state: 'stale', asOf: answer.fetched_at, reason: 'The last answer is too old to act on.' });
      setPage(answer.data);
      return false;
    }
    const last = 'last' in answer ? answer.last : null;
    setSource(
      last
        ? { state: 'stale', asOf: last.fetched_at, reason: noDataReason(answer) }
        : { state: 'unknown', asOf: null, reason: noDataReason(answer) },
    );
    setPage(last?.data ?? null);
    return false;
  }, [adapter]);

  useEffect(() => {
    open.current = true;
    // The first read starts after mount, like every later one.
    const first = window.setTimeout(() => void read(), 0);
    const timer = window.setInterval(() => void read(), REREAD_MS);
    return () => {
      open.current = false;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [read]);

  /** Reads the whole list again, because the one on screen can be seconds old. Without it nothing is asked. */
  const prepare = useCallback(async () => {
    if (!adapter) return;
    setStep('listing');
    setNote(null);
    const rows = new Map<string, RequestRow>();
    let before: string | null = null;
    for (let count = 0; count < MAX_PAGES; count += 1) {
      const answer = await adapter.list(before);
      if (!open.current) return;
      if (answer.state !== 'live') {
        setStep('idle');
        setNote('The engine did not answer with a fresh list. Nothing was stopped.');
        void read();
        return;
      }
      for (const row of answer.data.requests) if (willStop(row)) rows.set(row.request_id, row);
      before = answer.data.next;
      if (before === null) break;
    }
    setList({ rows: [...rows.values()], more: before !== null });
    setStep('confirm');
  }, [adapter, read]);

  const cancel = useCallback(() => {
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
  return {
    source,
    /** Why it cannot be used now, or null. */
    blocked: live ? null : (source.reason ?? 'The engine is not live.'),
    linked: adapter !== null,
    unfinished: live && page ? page.requests.filter(willStop).length : null,
    working: live && page ? working(page.requests) : null,
    more: Boolean(page?.next),
    list,
    step,
    note,
    setNote,
    read,
    prepare,
    cancel,
    confirm,
  };
}

export type StopEverythingState = ReturnType<typeof useStopEverything>;
