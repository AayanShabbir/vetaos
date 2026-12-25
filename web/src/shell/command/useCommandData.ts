import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEngine } from '../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../data/savant';
import { useLedger } from '../../ledger/ledgerStore';
import { createRequestAdapter, type RequestRead, type Snapshot } from '../../requests/requestAdapter';
import type { RequestDetail, RequestPage } from '../../requests/requestContract';
import { latest } from '../../requests/useEngineData';
import { exampleRequestBridge } from '../../stations/engine/approval/requestExample';
import { buildData, MAX_AGE_MS, type CommandData, type RequestsRead } from './data';

/** The list says nothing about each run, so requests are read one by one, this many at a time. */
const READERS = 4;
/** The screen is told after this many of them, not after each. */
const TELL_EVERY = 5;
/** Opening the palette again within this time shows the same read. */
const REUSE_MS = 10_000;

/** One read of the list, and how far the reading of its rows has come. */
interface Job {
  at: number;
  page: Promise<RequestRead<RequestPage>>;
  rows: string[];
  next: number;
  /** Rows with an answer, good or bad. */
  settled: Set<string>;
  readers: number;
}

/** What the command line can list and open. `read` answers as soon as the list of requests is there. */
export function useCommandData(open: boolean): { data: CommandData; read: () => Promise<CommandData> } {
  const { mode, allWorkspaceTasks } = useEngine();
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const [{ adapter, desktop, hasRequests }] = useState(() => {
    const app = window.vetaosDesktop;
    return {
      desktop: Boolean(app),
      hasRequests: Boolean(app?.dispatch),
      adapter: createRequestAdapter(app?.dispatch ?? exampleRequestBridge, {
        now: Date.now,
        maxAgeMs: MAX_AGE_MS,
        retryMs: 2000,
      }),
    };
  });
  const [{ requests, now }, setRead] = useState<{ requests: RequestsRead | null; now: number }>(() => ({
    requests: null,
    now: Date.now(),
  }));
  const job = useRef<Job | null>(null);
  const details = useRef(new Map<string, Snapshot<RequestDetail>>());

  const tasks = useMemo(() => {
    if (mode !== 'demo') return null;
    const changed = new Map(allWorkspaceTasks.map((task) => [task.task_id, task]));
    return DEMO_SNAPSHOT.tasks.map((task) => changed.get(task.task_id) ?? task);
  }, [mode, allWorkspaceTasks]);

  const input = useMemo(
    () => ({ desktop, hasRequests, ledger: ledgerResult, tasks }),
    [desktop, hasRequests, ledgerResult, tasks],
  );
  // Read through a ref, so that a task that moves does not start another read of the Engine.
  const current = useRef({ input, open, ledgerReadStatus, refreshLedger });
  useEffect(() => {
    current.current = { input, open, ledgerReadStatus, refreshLedger };
  });

  const stateOf = useCallback((from: Job, page: RequestRead<RequestPage>): RequestsRead => {
    const kept = from.rows.flatMap((id) => details.current.get(id) ?? []);
    const waiting = from.rows.filter((id) => !from.settled.has(id) && !details.current.has(id)).length;
    return { page, details: kept, waiting, unread: from.rows.length - kept.length - waiting };
  }, []);

  const readPage = useCallback((): Job => {
    if (job.current && Date.now() - job.current.at <= REUSE_MS) return job.current;
    const next: Job = { at: Date.now(), page: adapter.list(), rows: [], next: 0, settled: new Set(), readers: 0 };
    next.page = next.page.then((page) => {
      next.rows = (latest(page)?.data.requests ?? []).map((row) => row.request_id);
      if (job.current !== next) return page;
      // Runs that were read before stay listed as old copies until they are read again.
      details.current = new Map(
        next.rows.flatMap((id) => {
          const copy = details.current.get(id);
          return copy ? [[id, { ...copy, state: 'old' as const }]] : [];
        }),
      );
      setRead({ requests: stateOf(next, page), now: Date.now() });
      return page;
    });
    job.current = next;
    return next;
  }, [adapter, stateOf]);

  /** Reads the rows of the list, for as long as the palette is open and no newer list was read. */
  const readRows = useCallback(async () => {
    const mine = readPage();
    const page = await mine.page;
    const reader = async () => {
      while (job.current === mine && current.current.open && mine.next < mine.rows.length) {
        const id = mine.rows[mine.next++]!;
        const reply = await adapter.read(id);
        if (job.current !== mine) return;
        if (reply.state === 'denied') {
          // Without access nothing that was read earlier may stay on the screen, the list included.
          details.current.clear();
          job.current = { ...mine, page: Promise.resolve(reply), rows: [], next: 0, settled: new Set() };
          setRead({ requests: stateOf(job.current, reply), now: Date.now() });
          return;
        }
        const copy = latest(reply);
        if (copy) details.current.set(id, copy);
        else details.current.delete(id);
        mine.settled.add(id);
        if (mine.settled.size % TELL_EVERY === 0 || mine.settled.size === mine.rows.length) {
          setRead({ requests: stateOf(mine, page), now: Date.now() });
        }
      }
    };
    while (mine.readers < READERS) {
      mine.readers += 1;
      void reader().finally(() => {
        mine.readers -= 1;
      });
    }
  }, [adapter, readPage, stateOf]);

  const read = useCallback(async () => {
    if (desktop && !hasRequests) return buildData({ ...current.current.input, requests: null, now: Date.now() });
    const mine = readPage();
    const page = await mine.page;
    return buildData({ ...current.current.input, requests: stateOf(mine, page), now: Date.now() });
  }, [desktop, hasRequests, readPage, stateOf]);

  useEffect(() => {
    if (!open) return;
    if (!desktop || hasRequests) void readRows();
    // Only where a ledger can be read: a browser has none, and asking would only change its label.
    // Once for each opening. `refreshLedger` is another function after every route change, so it is not a reason to ask.
    const { ledgerReadStatus: status, refreshLedger: refresh } = current.current;
    if (window.vetaosDesktop?.listRuns && status !== 'loading' && status !== 'live' && status !== 'denied') void refresh();
  }, [open, desktop, hasRequests, readRows]);

  // What was live is not live any more after a while, also when the palette just stays open.
  const readAt = latest(requests?.page ?? null)?.fetched_at;
  useEffect(() => {
    if (!open || !desktop || !readAt) return;
    const left = Date.parse(readAt) + MAX_AGE_MS + 1 - Date.now();
    const timer = window.setTimeout(() => setRead((was) => ({ ...was, now: Date.now() })), Math.max(0, left));
    return () => window.clearTimeout(timer);
  }, [open, desktop, readAt]);

  const data = useMemo(() => buildData({ ...input, requests, now }), [input, now, requests]);
  return { data, read };
}
