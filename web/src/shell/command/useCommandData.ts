import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEngine } from '../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../data/savant';
import { useLedger } from '../../ledger/ledgerStore';
import { createRequestAdapter, type RequestRead } from '../../requests/requestAdapter';
import type { RequestDetail } from '../../requests/requestContract';
import { latest } from '../../requests/useEngineData';
import { exampleRequestBridge } from '../../stations/engine/approval/requestExample';
import { buildData, type CommandData, type RequestsRead } from './data';

/** The list says nothing about each run's tool, so the newest requests are read one by one, up to this many. */
const DETAIL_LIMIT = 20;
/** Opening the palette again within this time shows the same read. */
const REUSE_MS = 10_000;

const detailOf = (read: RequestRead<RequestDetail>) => latest(read)?.data ?? null;

/** What the command line can list and open. `read` reads again and answers with the fresh data. */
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
        maxAgeMs: 30_000,
        retryMs: 2000,
      }),
    };
  });
  const [requests, setRequests] = useState<RequestsRead | null>(null);
  const last = useRef<{ at: number; reply: Promise<RequestsRead | null> } | null>(null);

  const tasks = useMemo(() => {
    if (mode !== 'demo') return null;
    const now = new Map(allWorkspaceTasks.map((task) => [task.task_id, task]));
    return DEMO_SNAPSHOT.tasks.map((task) => now.get(task.task_id) ?? task);
  }, [mode, allWorkspaceTasks]);

  const input = useMemo(
    () => ({ desktop, hasRequests, ledger: ledgerResult, tasks }),
    [desktop, hasRequests, ledgerResult, tasks],
  );

  const readRequests = useCallback(async (): Promise<RequestsRead | null> => {
    if (desktop && !hasRequests) return null;
    const page = await adapter.list();
    const rows = page.state === 'denied' ? [] : (latest(page)?.data.requests ?? []);
    const replies = await Promise.all(rows.slice(0, DETAIL_LIMIT).map((row) => adapter.read(row.request_id)));
    const details = replies.map(detailOf).filter((item) => item !== null);
    return { page, details, unread: rows.length - details.length };
  }, [adapter, desktop, hasRequests]);

  const read = useCallback(async () => {
    if (!last.current || Date.now() - last.current.at > REUSE_MS) {
      last.current = { at: Date.now(), reply: readRequests() };
    }
    const reply = await last.current.reply;
    setRequests(reply);
    return buildData({ ...input, requests: reply });
  }, [input, readRequests]);

  useEffect(() => {
    if (!open) return;
    void read();
    // Only where a ledger can be read: a browser has none, and asking would only change its label.
    if (ledgerReadStatus === 'idle' && window.vetaosDesktop?.listRuns) void refreshLedger();
  }, [open, read, ledgerReadStatus, refreshLedger]);

  const data = useMemo(() => buildData({ ...input, requests }), [input, requests]);
  return { data, read };
}
