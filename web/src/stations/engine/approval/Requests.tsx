import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Btn,
  Empty,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  Segments,
  SectionTitle,
  StateChip,
  type Tone,
} from '../../../components/kit/kit';
import {
  createRequestAdapter,
  type NewRequest,
  type RequestRead,
} from '../../../requests/requestAdapter';
import type {
  CreateReply,
  RequestDetail,
  RequestEvent,
  RequestKind,
  RequestPage,
  RequestResult,
  RequestRow,
  RequestState,
} from '../../../requests/requestContract';
import { latest } from '../../../requests/useEngineData';
import { firstSign, loadLook, lookOf, saveLook } from '../../../veta/firstSign';
import { exampleRequestBridge } from './requestExample';
import { PatchView, ReportView } from './DiffView';
import approval from './EngineApprovalView.module.css';
import styles from './Requests.module.css';

/** `claude` leads; the rest are the tools named in modules/harnesses/roles.toml that have a tool folder. */
const HARNESSES = ['claude', 'codex', 'deepseek', 'opencode', 'hermes'] as const;
const DESKTOP_ONLY = 'Works in the desktop app. These are sample requests.';

const WORD: Record<RequestState, { tone: Tone; word: string }> = {
  draft: { tone: 'wait', word: 'Needs your yes' },
  active: { tone: 'ok', word: 'Running' },
  checking: { tone: 'ok', word: 'Checking' },
  done: { tone: 'ok', word: 'Done' },
  needs_owner: { tone: 'wait', word: 'Needs you' },
  stopped: { tone: 'idle', word: 'Stopped' },
};

/** A finished report can be unchecked; nothing unchecked may read as plain "Done". */
const stateView = (request: { state: RequestState; checked: boolean }) =>
  request.state === 'done' && !request.checked ? { tone: 'wait' as const, word: 'Not checked' } : WORD[request.state];

export function replyText(reply: CreateReply | { state: 'indeterminate' }): string {
  if (reply.state === 'accepted') return 'Done.';
  if (reply.state === 'declined') return 'Cancelled. Nothing was changed.';
  if (reply.state === 'denied') return 'Access denied.';
  if (reply.state === 'unreachable') return 'Rig not reachable. Nothing was changed.';
  if (reply.state === 'unavailable') return 'The Engine is not available.';
  if (reply.state === 'rejected') return `The Engine refused it: ${reply.code.replaceAll('_', ' ')}.`;
  return 'Nobody knows if it happened. Read the request again before retrying.';
}

const readProblem = (read: RequestRead<unknown>) => {
  if (read.state === 'unreachable') return read.message;
  if (read.state === 'unavailable') return 'The Engine is not available.';
  if (read.state === 'denied') return 'Access denied.';
  if (read.state === 'rejected') return replyText(read);
  return null;
};

/** The data of a read, or the older copy kept through an outage. */
const dataOf = <T,>(read: RequestRead<T> | null): T | null => {
  if (!read) return null;
  if (read.state === 'live' || read.state === 'old') return read.data;
  return 'last' in read ? (read.last?.data ?? null) : null;
};

export function useRequests() {
  const [{ adapter, example }] = useState(() => {
    const bridge = window.vetaosDesktop?.dispatch;
    return {
      example: !bridge,
      adapter: createRequestAdapter(bridge ?? exampleRequestBridge, {
        now: Date.now,
        maxAgeMs: 30_000,
        retryMs: 2000,
      }),
    };
  });
  const [list, setList] = useState<RequestRead<RequestPage> | null>(null);
  const [older, setOlder] = useState<{ rows: RequestRow[]; next: string | null } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const refresh = useCallback(
    () =>
      void adapter.list().then((read) => {
        setList(read);
        setOlder(null);
      }),
    [adapter],
  );
  useEffect(refresh, [refresh]);
  // A run moved: read the rows again, and keep the older ones on screen.
  const reread = useCallback(() => void adapter.list().then(setList), [adapter]);
  const next = older ? older.next : (dataOf(list)?.next ?? null);
  const loading = useRef(false);
  const loadOlder = async () => {
    if (loading.current) return;
    loading.current = true;
    const read = await adapter.list(next);
    loading.current = false;
    const page = dataOf(read);
    if (page) setOlder((now) => ({ rows: [...(now?.rows ?? []), ...page.requests], next: page.next }));
    else if (read.state === 'denied') {
      // Access is gone, so what was read earlier leaves the screen too.
      setList(read);
      setOlder(null);
    } else setNote(readProblem(read));
  };
  const stopAll = async () => {
    setNote(replyText(await adapter.stopAll()));
    refresh();
  };
  return { adapter, example, list, older, next, loadOlder, refresh, reread, stopAll, note };
}

type Requests = ReturnType<typeof useRequests>;

/** The bridge never tells the page its workspace id, and the desktop app has one. */
const LOOK = 'desktop';

/** Veta's three lines: what changed since the last look, what is running, what needs the owner. */
function VetaLines({ list }: { list: RequestRead<RequestPage> }) {
  // The look saved before this screen opened, so reading again does not compare the list with itself.
  const [before] = useState(() => loadLook(LOOK));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, []);
  const snapshot = latest(list);
  const records = snapshot?.data.requests ?? [];
  const source = {
    readable: list.state === 'live' || list.state === 'old',
    fetchedAt: snapshot ? Date.parse(snapshot.fetched_at) : null,
    more: Boolean(snapshot?.data.next),
  };
  useEffect(() => {
    const look = lookOf(records, loadLook(LOOK), now, source);
    if (look) saveLook(LOOK, look);
  });
  return (
    <div data-testid="veta-lines">
      {firstSign(records, before, now, source).map((line, i) => (
        <p key={i}>{line.text}</p>
      ))}
    </div>
  );
}

export function RequestQueue({
  requests,
  selectedId,
  onPick,
  onAsk,
}: {
  requests: Requests;
  selectedId: string | null;
  onPick: (requestId: string) => void;
  onAsk: () => void;
}) {
  const { list, older, next, loadOlder, refresh, example, stopAll, note } = requests;
  const rows = [...(dataOf(list)?.requests ?? []), ...(older?.rows ?? [])];
  const problem = list ? readProblem(list) : null;
  return (
    <section className={approval.section} aria-label="Requests">
      <SectionTitle>Requests</SectionTitle>
      {/* Sample requests are not the Engine's records, so Veta says nothing about them. */}
      {!example && list ? <VetaLines list={list} /> : null}
      <div className={styles.actions}>
        <Btn variant="chosen" data-testid="request-new" onClick={onAsk}>
          New request
        </Btn>
        <Btn
          variant="danger"
          data-testid="request-stop-all"
          disabled={example}
          title={example ? DESKTOP_ONLY : 'Stop every running request'}
          onClick={() => void stopAll()}
        >
          Stop everything
        </Btn>
      </div>
      {note ? <p role="status">{note}</p> : null}
      {problem ? (
        <div className={styles.actions}>
          <Meta>{problem}</Meta>
          <Btn onClick={refresh}>Read again</Btn>
        </div>
      ) : null}
      <RowList>
        {rows.map((row) => (
          <li key={row.request_id}>
            <Row
              title={row.goal}
              meta={`${row.kind} · ${row.lead_harness} · ${row.runs_used} of ${row.max_runs} runs`}
              trailing={<StateChip tone={stateView(row).tone}>{stateView(row).word}</StateChip>}
              selected={selectedId === row.request_id}
              data-testid={`request-row-${row.request_id}`}
              onClick={() => onPick(row.request_id)}
            />
          </li>
        ))}
      </RowList>
      {next ? <Btn onClick={() => void loadOlder()}>Older requests</Btn> : null}
    </section>
  );
}

const amount = (total: { known: number | null; unknown_runs: number }) => {
  if (total.known === null) return 'Unknown';
  const known = total.known.toLocaleString('en-US');
  return total.unknown_runs ? `${known} · ${total.unknown_runs} runs unknown` : known;
};

/** One request: approve it, watch it, stop it, read what came back. */
export function RequestPane({ requests, requestId }: { requests: Requests; requestId: string }) {
  const { adapter, example, refresh, reread } = requests;
  const [read, setRead] = useState<RequestRead<RequestDetail> | null>(null);
  const [result, setResult] = useState<RequestRead<RequestResult> | null>(null);
  const [events, setEvents] = useState<RequestEvent[]>([]);
  const [watchProblem, setWatchProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = dataOf(read);
  const state = request?.state;
  const finished = state === 'done' || state === 'needs_owner' || state === 'stopped';
  const running = state === 'active' || state === 'checking';

  const load = useCallback(() => void adapter.read(requestId).then(setRead), [adapter, requestId]);
  useEffect(load, [load]);
  useEffect(() => {
    if (finished) void adapter.result(requestId).then(setResult);
  }, [adapter, requestId, finished]);
  useEffect(() => {
    if (!running) return;
    const stop = new AbortController();
    void adapter.watch(
      requestId,
      (update) => {
        if (update.state !== 'live') {
          setWatchProblem(readProblem(update));
          // Refused: read again, so nothing read earlier stays on screen.
          if (update.state === 'denied' || update.state === 'rejected') load();
          return;
        }
        setWatchProblem(null);
        if (update.events.length) setEvents((now) => [...now, ...update.events].slice(-100));
        if (update.events.length || update.ended) {
          load();
          reread();
        }
      },
      stop.signal,
    );
    return () => stop.abort();
  }, [adapter, requestId, running, load, reread]);

  const act = async (action: () => Promise<CreateReply | { state: 'indeterminate' }>) => {
    setBusy(true);
    setNote(replyText(await action()));
    setBusy(false);
    load();
    refresh();
  };

  if (!request) {
    const problem = read ? readProblem(read) : null;
    return (
      <Panel aria-label="Request" title="Request" className={approval.pane}>
        <Empty title={problem ? 'Not read' : 'Reading'} loading={!read}>
          {problem ? <p>{problem}</p> : null}
          {problem ? <Btn onClick={load}>Read again</Btn> : null}
        </Empty>
      </Panel>
    );
  }

  const view = stateView(request);
  const output = dataOf(result);
  const stale = read ? (readProblem(read) ?? (read.state === 'old' ? `Old copy from ${read.fetched_at}` : null)) : null;
  return (
    <>
      <Panel
        aria-label="Request"
        data-testid="request-detail"
        className={approval.pane}
        bodyClassName={approval.decisionBody}
      >
        <header className={approval.cardHead}>
          <div>
            <h2 className={approval.cardTitle}>{request.goal}</h2>
            <Meta>{`${request.kind} · ${request.repo} · ${request.base_sha.slice(0, 7)} · ${request.request_id}`}</Meta>
          </div>
          <StateChip tone={view.tone}>{view.word}</StateChip>
        </header>
        {stale || watchProblem ? (
          <div className={styles.actions}>
            <Meta>{watchProblem ?? stale}</Meta>
            <Btn onClick={load}>Read again</Btn>
          </div>
        ) : null}
        {request.reason ? <p>{request.reason}</p> : null}
        <section className={approval.section} aria-label="What you approve">
          <SectionTitle>What you approve</SectionTitle>
          <KeyValue
            rows={[
              ['Lead', request.lead_harness],
              ['Tools', request.harnesses.join(', ')],
              ['Files it may touch', request.paths.join(', ')],
              ['Limits', `${request.max_runs} runs · ${request.max_minutes} minutes`],
              ['Approval hash', request.digest.slice(0, 12)],
            ]}
          />
        </section>
        <div className={styles.actions}>
          {state === 'draft' ? (
            <Btn
              variant="chosen"
              data-testid="request-approve"
              disabled={example || busy}
              onClick={() => void act(() => adapter.approve(requestId))}
            >
              Approve
            </Btn>
          ) : null}
          {running ? (
            <Btn
              variant="danger"
              data-testid="request-stop"
              disabled={example || busy}
              onClick={() => void act(() => adapter.stopRequest(requestId))}
            >
              Stop request
            </Btn>
          ) : null}
        </div>
        {example && !finished ? <Meta>{DESKTOP_ONLY}</Meta> : null}
        {note ? (
          <p role="status" data-testid="request-note">
            {note}
          </p>
        ) : null}
        <SectionTitle>{`Runs · ${request.runs_used} of ${request.max_runs} used`}</SectionTitle>
        {request.runs.length ? (
          <ul className={styles.runs}>
            {request.runs.map((run) => (
              <li key={run.run_id}>
                <span>
                  <strong>{run.harness}</strong> <Meta>{`${run.kind} · ${run.run_id}`}</Meta>
                </span>
                <StateChip tone={run.state === 'failed' ? 'fail' : run.state === 'succeeded' ? 'ok' : 'idle'}>
                  {run.state}
                </StateChip>
                {run.state === 'running' || run.state === 'queued' ? (
                  <Btn
                    variant="danger"
                    disabled={example || busy}
                    onClick={() => void act(() => adapter.stopBranch(run.run_id))}
                  >
                    Stop
                  </Btn>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Meta>No run starts before you approve.</Meta>
        )}
        {events.length ? (
          <section className={approval.section} aria-label="Live steps">
            <SectionTitle>Live steps</SectionTitle>
            <pre className={styles.output}>
              {events.map((event) => `${event.at.slice(11, 19)} ${event.type} ${event.state ?? ''}`).join('\n')}
            </pre>
          </section>
        ) : null}
        <section className={approval.section} aria-label="Used">
          <SectionTitle>Used</SectionTitle>
          <KeyValue
            rows={[
              ['Tokens in', amount(request.usage.tokens_in)],
              ['Tokens out', amount(request.usage.tokens_out)],
              ['Cost, USD', amount(request.usage.cost_usd)],
            ]}
          />
        </section>
      </Panel>

      <Panel
        aria-label="Result"
        title={request.kind === 'report' ? 'Report' : 'Files changed'}
        meta={example ? 'Example data' : undefined}
        data-testid="request-result"
        className={[approval.pane, styles.result, output?.patch ? approval.full : ''].join(' ')}
        bodyClassName={approval.decisionBody}
      >
        {output ? (
          <>
            <StateChip tone={output.checked ? 'ok' : 'wait'}>
              {output.checked ? 'Checked' : 'Not checked'}
            </StateChip>
            {output.report ? <ReportView key={request.request_id} report={output.report} /> : null}
            {output.patch ? <PatchView key={request.request_id} label="Files changed" patch={output.patch} /> : null}
            {output.report || output.patch ? null : <Meta>Nothing was returned.</Meta>}
          </>
        ) : result && readProblem(result) ? (
          <div className={styles.actions}>
            <Meta>{readProblem(result)}</Meta>
            <Btn onClick={() => void adapter.result(requestId).then(setResult)}>Read again</Btn>
          </div>
        ) : (
          <Meta>{`No ${request.kind === 'report' ? 'report' : 'code change'} yet. It appears here when the request ends.`}</Meta>
        )}
      </Panel>
    </>
  );
}

const BASE_SHA = /^[0-9a-f]{40}$/;
const REPO = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** The same rule as `isPath` in desktop/src/engineRequestService.mjs. */
const isRepoPath = (path: string) =>
  [...path].length <= 200 &&
  !path.includes('\\') &&
  path
    .replace(/\/$/, '')
    .split('/')
    .every((part) => part !== '' && part !== '.' && part !== '..');

/** The first thing the desktop bridge would refuse, in plain words, or null when the form can be sent. */
export function formProblem(form: NewRequest): string | null {
  if (!form.goal.trim()) return 'Say what you want.';
  if ([...form.goal].length > 2000) return 'The goal is longer than 2000 characters.';
  if (!REPO.test(form.repo)) return 'Name the repository.';
  if (!BASE_SHA.test(form.baseSha)) return 'Paste the full 40-character base commit.';
  if (!form.paths.length || form.paths.length > 50) return 'List 1 to 50 paths it may touch, one per line.';
  if (!form.paths.every(isRepoPath))
    return 'Paths are inside the repository, at most 200 characters: no leading slash, ".", ".." or "//".';
  if (!Number.isInteger(form.maxRuns) || form.maxRuns < 1 || form.maxRuns > 20) return 'Runs: 1 to 20.';
  if (!Number.isInteger(form.maxMinutes) || form.maxMinutes < 5 || form.maxMinutes > 480)
    return 'Minutes: 5 to 480.';
  return null;
}

export function AskPane({ requests, onCreated }: { requests: Requests; onCreated: (requestId: string) => void }) {
  const { adapter, example, refresh } = requests;
  const [goal, setGoal] = useState('');
  const [kind, setKind] = useState<RequestKind>('change');
  const [repo, setRepo] = useState('vetaos');
  const [baseSha, setBaseSha] = useState('');
  const [helpers, setHelpers] = useState<ReadonlySet<string>>(new Set(['codex']));
  const [paths, setPaths] = useState('');
  const [maxRuns, setMaxRuns] = useState(4);
  const [maxMinutes, setMaxMinutes] = useState(60);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const form: NewRequest = {
    goal: goal.trim(),
    kind,
    repo: repo.trim(),
    baseSha: baseSha.trim(),
    leadHarness: 'claude',
    harnesses: ['claude', ...HARNESSES.filter((h) => h !== 'claude' && helpers.has(h))],
    paths: paths.split('\n').map((p) => p.trim()).filter(Boolean),
    maxRuns,
    maxMinutes,
  };
  const problem = formProblem(form);

  const send = async () => {
    setBusy(true);
    const reply = await adapter.create(form);
    setBusy(false);
    refresh();
    // The person may have picked something else while this was being sent.
    if (!open.current) return;
    if (reply.state === 'accepted' && 'request_id' in reply) onCreated(reply.request_id);
    else setNote(replyText(reply));
  };

  return (
    <Panel
      aria-label="New request"
      title="New request"
      meta="Nothing runs until you approve the draft."
      data-testid="request-ask"
      className={`${approval.pane} ${styles.ask}`}
    >
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!problem && !example && !busy) void send();
        }}
      >
        <label className={styles.field}>
          What do you want?
          <textarea rows={4} value={goal} onChange={(e) => setGoal(e.target.value)} />
        </label>
        <Segments
          label="Kind"
          ariaLabel="Kind of request"
          value={kind}
          onSelect={setKind}
          options={[
            { value: 'change', label: 'Change code' },
            { value: 'report', label: 'Report' },
          ]}
        />
        <Segments
          label="Helpers"
          ariaLabel="Tools that may help Claude"
          value={helpers}
          onSelect={(name) =>
            setHelpers((now) => {
              const next = new Set(now);
              if (!next.delete(name)) next.add(name);
              return next;
            })
          }
          options={HARNESSES.filter((h) => h !== 'claude').map((h) => ({ value: h, label: h }))}
        />
        <div className={styles.pair}>
          <label className={styles.field}>
            Repository
            <input value={repo} onChange={(e) => setRepo(e.target.value)} />
          </label>
          <label className={styles.field}>
            Base commit
            <input value={baseSha} spellCheck={false} onChange={(e) => setBaseSha(e.target.value)} />
          </label>
        </div>
        <label className={styles.field}>
          Files it may touch, one per line
          <textarea rows={3} value={paths} spellCheck={false} onChange={(e) => setPaths(e.target.value)} />
        </label>
        <div className={styles.pair}>
          <label className={styles.field}>
            Runs at most
            <input type="number" min={1} max={20} value={maxRuns} onChange={(e) => setMaxRuns(Number(e.target.value))} />
          </label>
          <label className={styles.field}>
            Minutes at most
            <input
              type="number"
              min={5}
              max={480}
              value={maxMinutes}
              onChange={(e) => setMaxMinutes(Number(e.target.value))}
            />
          </label>
        </div>
        <div className={styles.actions}>
          <Btn type="submit" variant="chosen" data-testid="request-send" disabled={Boolean(problem) || example || busy}>
            Create draft
          </Btn>
          <Meta>{example ? DESKTOP_ONLY : (problem ?? 'Ready to create.')}</Meta>
        </div>
        {note ? <p role="status">{note}</p> : null}
      </form>
    </Panel>
  );
}
