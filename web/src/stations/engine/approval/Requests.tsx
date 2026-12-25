import { useCallback, useEffect, useRef, useState } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import type { Source } from '../../../components/deck';
import { Btn, Empty, KeyValue, Meta, Row, RowList, Segments, StateChip, type Tone } from '../../../components/kit/kit';
import {
  createRequestAdapter,
  REQUEST_MAX_AGE_MS,
  type NewRequest,
  type RequestRead,
  type Snapshot,
} from '../../../requests/requestAdapter';
import type {
  CreateReply,
  RequestDetail,
  RequestEvent,
  RequestKind,
  RequestPage,
  RequestResult,
  RequestRow,
  RequestRun,
  RequestState,
} from '../../../requests/requestContract';
import { latest } from '../../../requests/useEngineData';
import { firstSign, loadLook, lookOf, saveLook } from '../../../veta/firstSign';
import { exampleRequestBridge } from './requestExample';
import { PatchView, ReportView } from './DiffView';
import { FreshPanel } from './FreshPanel';
import { HoldButton } from './HoldButton';
import { RequestPath } from './RequestPath';
import { isFresh, useFresh } from './useFresh';
import { useNamedActions } from './useNamedActions';
import { useSeen } from './useSeen';
import { useSlowNow } from './useSlowNow';
import { formatUtcMinutes } from './when';
import approval from './EngineApprovalView.module.css';
import styles from './Requests.module.css';

/** `claude` leads; the rest are the tools named in modules/harnesses/roles.toml that have a tool folder. */
const HARNESSES = ['claude', 'codex', 'deepseek', 'opencode', 'hermes'] as const;
const DESKTOP_ONLY = 'Works in the desktop app. These are sample requests.';
const TOO_OLD = 'This read is more than 30 s old. Read the request again.';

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
  if (reply.state === 'rejected' && reply.code === 'digest_changed')
    return 'The request changed after you read it. Nothing was approved.';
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

/** How far a read can be trusted, for the badge of its panel. */
function sourceOf(read: RequestRead<unknown> | null, example: boolean): Source {
  if (example) return { state: 'sample', asOf: null };
  if (!read) return { state: 'unknown', asOf: null, reason: 'Reading.' };
  if (read.state === 'live') return { state: 'live', asOf: read.fetched_at };
  if (read.state === 'old') return { state: 'stale', asOf: read.fetched_at };
  const last = 'last' in read ? read.last : null;
  return last ? { state: 'stale', asOf: last.fetched_at } : { state: 'unknown', asOf: null, reason: 'No request was read.' };
}

/** The badge of a list of pages: as old as its oldest page, and live only while every page is. */
function pagesSource(first: Source, older: readonly Snapshot<RequestPage>[]): Source {
  return older.reduce<Source>((worst, page) => {
    if (worst.state !== 'live' && worst.state !== 'stale') return worst;
    const before = worst.asOf !== null && Date.parse(worst.asOf) <= Date.parse(page.fetched_at);
    return {
      state: page.state === 'old' ? 'stale' : worst.state,
      asOf: before ? worst.asOf : page.fetched_at,
    };
  }, first);
}

export function useRequests() {
  const [{ adapter, example }] = useState(() => {
    const bridge = window.vetaosDesktop?.dispatch;
    return {
      example: !bridge,
      adapter: createRequestAdapter(bridge ?? exampleRequestBridge, {
        now: Date.now,
        maxAgeMs: REQUEST_MAX_AGE_MS,
        retryMs: 2000,
      }),
    };
  });
  const [list, setList] = useState<RequestRead<RequestPage> | null>(null);
  const [older, setOlder] = useState<readonly Snapshot<RequestPage>[]>([]);
  const [note, setNote] = useState<string | null>(null);
  /** Goes up when the requests are read again, so that the open one is read again with them. */
  const [round, setRound] = useState(0);
  // Only the newest read of the first page may land. `reset` tells a page on its way that its list is gone.
  const turn = useRef(0);
  const reset = useRef(0);

  // Access is gone, so what was read earlier leaves the screen, whichever call was refused.
  const deny = useCallback(() => {
    turn.current += 1;
    reset.current += 1;
    setList({ state: 'denied' });
    setOlder([]);
  }, []);
  const fetchFirst = useCallback(() => {
    const mine = ++turn.current;
    void adapter.list().then((read) => {
      if (read.state === 'denied') deny();
      else if (mine === turn.current) setList(read);
    });
  }, [adapter, deny]);
  useEffect(fetchFirst, [fetchFirst]);
  // A run moved, or the owner came back: read the rows again, and keep the older ones on screen.
  const reread = useCallback(() => {
    setRound((now) => now + 1);
    fetchFirst();
  }, [fetchFirst]);
  const refresh = useCallback(() => {
    reset.current += 1;
    setOlder([]);
    reread();
  }, [reread]);

  const next = older.length ? older[older.length - 1]!.data.next : (dataOf(list)?.next ?? null);
  const loading = useRef(false);
  const loadOlder = async () => {
    if (loading.current) return;
    loading.current = true;
    const mine = reset.current;
    const read = await adapter.list(next);
    loading.current = false;
    if (read.state === 'denied') return deny();
    if (mine !== reset.current) return;
    const page = latest(read);
    // Each page keeps its own time, so an old one cannot borrow the badge of the first.
    if (page) setOlder((now) => [...now, page]);
    setNote(readProblem(read));
  };
  const stopAll = async () => {
    const reply = await adapter.stopAll();
    setNote(replyText(reply));
    if (reply.state === 'denied') deny();
    else refresh();
  };
  // A request that moved to the first page can still stand in an older one. The newest read of it counts.
  const known = new Set<string>();
  const rows = [...(dataOf(list)?.requests ?? []), ...older.flatMap((page) => page.data.requests)].filter((row) => {
    if (known.has(row.request_id)) return false;
    known.add(row.request_id);
    return true;
  });
  const source = pagesSource(sourceOf(list, example), older);
  return { adapter, example, list, rows, source, next, round, loadOlder, refresh, reread, deny, stopAll, note };
}

type Requests = ReturnType<typeof useRequests>;

/** The bridge never tells the page its workspace id, and the desktop app has one. */
const LOOK = 'desktop';

/** Veta's three lines: what changed since the last look, what is running, what needs the owner. */
function VetaLines({ list }: { list: RequestRead<RequestPage> }) {
  // The look saved before this screen opened, so reading again does not compare the list with itself.
  const [before] = useState(() => loadLook(LOOK));
  const now = useSlowNow(30_000);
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
  const { list, rows, source, next, loadOlder, refresh, example, stopAll, note } = requests;
  const problem = list ? readProblem(list) : null;
  const fresh = useFresh(source.state === 'live' ? source.asOf : null, REQUEST_MAX_AGE_MS);
  const old = source.state === 'stale' || (source.state === 'live' && !fresh);
  const ask: NamedAction = {
    name: 'approval.newRequest',
    label: () => 'Write a new request',
    run: onAsk,
  };
  // The desktop app does not ask before this one, so the hold is its only confirm.
  const [asked, setAsked] = useState(false);
  const stopEverything: NamedAction = {
    name: 'approval.stopAll',
    label: () => 'Ask to stop every request. It still needs your hold',
    blocked: () => (example ? DESKTOP_ONLY : null),
    run: () => setAsked(true),
  };
  // Red only when something can be running. A list that was not read in full may hide a run.
  const idle = list?.state === 'live' && !next && !rows.some(mayRun);
  const readAgain: NamedAction = {
    name: 'approval.readRequests',
    label: () => 'Read the requests again',
    run: refresh,
  };
  const olderRows: NamedAction = {
    name: 'approval.olderRequests',
    label: () => 'Show older requests',
    blocked: () => (next ? null : 'There are no older requests'),
    run: () => void loadOlder(),
  };
  useNamedActions([ask, stopEverything, readAgain, olderRows]);
  return (
    <FreshPanel
      title="Requests"
      source={source}
      maxAgeMs={REQUEST_MAX_AGE_MS}
      className={styles.requests}
    >
      {/* Sample requests are not the Engine's records, so Veta says nothing about them. */}
      {!example && list ? <VetaLines list={list} /> : null}
      <RowList>
        {rows.map((row) => (
          <li key={row.request_id}>
            <Row
              title={row.goal}
              meta={
                <>
                  <StateChip tone={stateView(row).tone}>{stateView(row).word}</StateChip>
                  <span>{`${row.kind}, ${row.runs_used} of ${row.max_runs} runs`}</span>
                </>
              }
              className={approval.gateRow}
              selected={selectedId === row.request_id}
              data-testid={`request-row-${row.request_id}`}
              onClick={() => onPick(row.request_id)}
            />
          </li>
        ))}
      </RowList>
      {problem || old ? (
        <div className={styles.actions}>
          {problem ? <Meta>{problem}</Meta> : null}
          <Btn action={readAgain}>Read again</Btn>
        </div>
      ) : null}
      {next ? <Btn action={olderRows}>Older requests</Btn> : null}
      {note ? <p role="status">{note}</p> : null}
      <div className={styles.actions}>
        <Btn data-testid="request-new" action={ask}>
          New request
        </Btn>
        <HoldButton
          variant={idle ? 'outline' : 'danger'}
          data-testid="request-stop-all"
          disabled={example}
          action={stopEverything}
          arg=""
          onHeld={() => {
            setAsked(false);
            void stopAll();
          }}
        >
          Stop all
        </HoldButton>
      </div>
      {asked ? <p role="status">Keep Stop all pressed for 0.8 s.</p> : null}
    </FreshPanel>
  );
}

/** What "stop all" can end: a request that is not over, or a run that outlived its request. */
const mayRun = (row: RequestRow) =>
  row.state === 'active' || row.state === 'checking' || row.state === 'needs_owner' || row.run_states.length > 0;

const amount = (total: { known: number | null; unknown_runs: number }) => {
  if (total.known === null) return 'Unknown';
  const known = total.known.toLocaleString('en-US');
  return total.unknown_runs ? `${known} · ${total.unknown_runs} runs unknown` : known;
};

/** The runs below `runId` that have not ended. The Engine stops them together with it. */
function runsBelow(runs: readonly RequestRun[], runId: string): string[] {
  const under = new Set([runId]);
  // A run is listed after the one that started it, but nothing promises that, so go on until none is added.
  for (let size = 0; size !== under.size; ) {
    size = under.size;
    for (const run of runs) if (run.parent_run_id && under.has(run.parent_run_id)) under.add(run.run_id);
  }
  under.delete(runId);
  return runs.filter((run) => under.has(run.run_id) && canStop(run)).map((run) => run.run_id);
}

const canStop = (run: RequestRun) => run.state === 'running' || run.state === 'queued';

/** Everything a yes is given for. The digest covers these terms; the page also checks what it drew. */
const termsOf = (request: RequestDetail) =>
  JSON.stringify([
    request.request_id,
    request.digest,
    request.goal,
    request.kind,
    request.repo,
    request.base_sha,
    request.lead_harness,
    request.harnesses,
    request.paths,
    request.max_runs,
    request.max_minutes,
  ]);

/** One request: approve it, watch it, stop it, read what came back. */
export function RequestPane({ requests, requestId }: { requests: Requests; requestId: string }) {
  const { adapter, example, list, round, refresh, reread, deny } = requests;
  const denied = list?.state === 'denied';
  const [held, setHeld] = useState<{ round: number; read: RequestRead<RequestDetail> } | null>(null);
  const [result, setResult] = useState<RequestRead<RequestResult> | null>(null);
  const [events, setEvents] = useState<RequestEvent[]>([]);
  const [watchProblem, setWatchProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Without access nothing read earlier may stay, nor come back when access does.
  if (denied && (held || result || events.length)) {
    setHeld(null);
    setResult(null);
    setEvents([]);
  }
  const read = denied ? null : (held?.read ?? null);
  const request = dataOf(read);
  const state = request?.state;
  const finished = state === 'done' || state === 'needs_owner' || state === 'stopped';
  const running = state === 'active' || state === 'checking';

  // It is read again with every round of the list. Only the newest read may land.
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    void adapter.read(requestId).then((next) => {
      if (next.state === 'denied') deny();
      else if (mine === turn.current) setHeld({ round, read: next });
    });
  }, [adapter, requestId, round, deny]);
  const loadResult = useCallback(
    () =>
      void adapter.result(requestId).then((next) => {
        if (next.state === 'denied') deny();
        else setResult(next);
      }),
    [adapter, requestId, deny],
  );
  useEffect(() => {
    if (finished) loadResult();
  }, [finished, loadResult]);
  useEffect(() => {
    if (!running) return;
    const stop = new AbortController();
    void adapter.watch(
      requestId,
      (update) => {
        if (update.state === 'denied') return deny();
        if (update.state !== 'live') {
          setWatchProblem(readProblem(update));
          // Refused: read again, so nothing read earlier stays on screen.
          if (update.state === 'rejected') reread();
          return;
        }
        setWatchProblem(null);
        if (update.events.length) setEvents((now) => [...now, ...update.events].slice(-100));
        // Each answer shows that the link is alive, so the rest is read again before it gets too old.
        reread();
      },
      stop.signal,
    );
    return () => stop.abort();
  }, [adapter, requestId, running, reread, deny]);

  const act = async (action: () => Promise<CreateReply | { state: 'indeterminate' }>) => {
    setBusy(true);
    const reply = await action();
    setNote(replyText(reply));
    setBusy(false);
    if (reply.state === 'denied') deny();
    else refresh();
  };

  // A yes is bound to what was on screen when it was opened. When that moves, the owner reads it again first.
  const lock = useSeen(request, request && termsOf(request));
  const asOf = read?.state === 'live' ? read.fetched_at : null;
  const fresh = useFresh(asOf, REQUEST_MAX_AGE_MS) || example;
  const approveBlock =
    state !== 'draft'
      ? 'This request does not wait for a yes'
      : example
        ? DESKTOP_ONLY
        : busy
          ? 'An answer is on its way.'
          : lock.changed
            ? 'Locked: the request changed after you opened it.'
            : held?.round !== round
              ? 'Reading the request again.'
              : fresh
                ? null
                : TOO_OLD;
  const approve = () => {
    const seen = lock.seen;
    if (approveBlock || !seen) return;
    // The timer that ends a read can be late, so the last word is the clock's.
    if (!isFresh(asOf, REQUEST_MAX_AGE_MS, Date.now())) return setNote(TOO_OLD);
    void act(() => adapter.approve(requestId, seen.digest));
  };
  const [asked, setAsked] = useState(false);
  /** The stop that was pressed too short, in words: what it ends when it is held. */
  const [askedStop, setAskedStop] = useState<string | null>(null);
  const approveRequest: NamedAction = {
    name: 'approval.approveRequest',
    label: () => 'Ask to approve this request. It still needs your hold',
    blocked: (id) => (id && id !== requestId ? `Open ${id} first` : approveBlock),
    run: () => setAsked(true),
  };
  const stopRequest: NamedAction = {
    name: 'approval.stopRequest',
    label: () => `Ask to stop ${requestId} and all its runs. It still needs your hold`,
    blocked: (id) => {
      if (id && id !== requestId) return `Open ${id} first`;
      if (!running) return 'This request is not running';
      return example ? DESKTOP_ONLY : busy ? 'An answer is on its way.' : null;
    },
    run: () => setAskedStop(`Keep Stop pressed for 0.8 s to stop ${requestId} and all its runs.`),
  };
  const branchText = (runId: string) => {
    const below = runsBelow(request?.runs ?? [], runId);
    const rest =
      below.length > 1 ? ` and the ${below.length} runs below it: ${below.join(', ')}` : below.length ? ` and ${below[0]}, which it started` : '';
    return `${runId || 'one run'}${rest}`;
  };
  const stopBranch: NamedAction = {
    name: 'approval.stopBranch',
    label: (runId) => `Ask to stop ${branchText(runId)}. It still needs your hold`,
    blocked: (runId) => {
      const run = request?.runs.find((item) => item.run_id === runId);
      if (!run) return 'Name a run of this request';
      if (!canStop(run)) return `${runId} is not running`;
      return example ? DESKTOP_ONLY : busy ? 'An answer is on its way.' : null;
    },
    run: (runId) => setAskedStop(`Keep Stop pressed for 0.8 s to stop ${branchText(runId)}.`),
  };
  const takeDigest: NamedAction = {
    name: 'approval.takeRequest',
    label: () => 'Judge the request as it is now',
    blocked: () => (lock.changed ? null : 'The request did not change'),
    run: lock.take,
  };
  const readAgain: NamedAction = {
    name: 'approval.readRequest',
    label: () => 'Read this request again',
    run: reread,
  };
  useNamedActions([approveRequest, stopRequest, stopBranch, takeDigest, readAgain]);

  if (!request) {
    const problem = denied ? 'Access denied.' : read ? readProblem(read) : null;
    return (
      <FreshPanel
        title="Request"
        source={{ state: 'unknown', asOf: null, reason: problem ? 'No request was read.' : 'Reading.' }}
        className={`${approval.hero} ${approval.alone}`}
      >
        <Empty title={problem ? 'Not read' : 'Reading'} loading={!problem}>
          {problem ? <p>{problem}</p> : null}
          {problem ? <Btn action={readAgain}>Read again</Btn> : null}
          {note && !denied ? <p role="status">{note}</p> : null}
        </Empty>
      </FreshPanel>
    );
  }

  const view = stateView(request);
  const output = dataOf(result);
  const patch = output?.patch ?? null;
  const stale = read ? (readProblem(read) ?? (read.state === 'old' ? `Old copy from ${formatUtcMinutes(read.fetched_at)}` : fresh ? null : TOO_OLD)) : null;
  const source = sourceOf(read, example);
  const facts = (
    <div className={styles.facts}>
      <section aria-label="Limits">
        <h3>Limits</h3>
        <KeyValue
          rows={[
            ['Lead', request.lead_harness],
            ['Tools', request.harnesses.join(', ')],
            ['Files it may touch', request.paths.join(', ')],
            ['Limits', `${request.max_runs} runs · ${request.max_minutes} minutes`],
            ['Base commit', `${request.repo} at ${request.base_sha.slice(0, 7)}`],
            ['Approval hash', request.digest.slice(0, 12)],
          ]}
        />
      </section>
      <section aria-label="Used">
        <h3>Used</h3>
        <KeyValue
          rows={[
            ['Runs', `${request.runs_used} of ${request.max_runs}`],
            ['Tokens in', amount(request.usage.tokens_in)],
            ['Tokens out', amount(request.usage.tokens_out)],
            ['Cost, USD', amount(request.usage.cost_usd)],
          ]}
        />
      </section>
      {events.length ? (
        <section aria-label="Steps">
          <h3>Steps</h3>
          <pre className={styles.output}>
            {events.map((event) => `${event.at.slice(11, 19)} ${event.type} ${event.state ?? ''}`).join('\n')}
          </pre>
        </section>
      ) : null}
    </div>
  );
  const outcome = (
    <FreshPanel
      hero={Boolean(patch)}
      title={request.kind === 'report' ? 'Report' : 'Files changed'}
      source={output || example ? sourceOf(result, example) : { state: 'unknown', asOf: null, reason: noResult(request.kind) }}
      data-testid="request-result"
      className={patch ? `${approval.hero} ${styles.first}` : output?.report ? undefined : approval.fit}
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
          <Btn onClick={loadResult}>Read again</Btn>
        </div>
      ) : example ? (
        <Meta>{noResult(request.kind)}</Meta>
      ) : null}
    </FreshPanel>
  );
  return (
    <>
      <FreshPanel
        hero={!patch}
        title="What you approve"
        source={source}
        maxAgeMs={REQUEST_MAX_AGE_MS}
        data-testid="request-detail"
        className={patch ? styles.aside : approval.hero}
      >
        <header className={approval.answer} data-tone={running ? 'run' : view.tone}>
          <div className={approval.said}>
            <h2 className={approval.verdict}>{view.word}</h2>
            <p>{request.goal}</p>
            <Meta>{`${request.request_id} · ${request.kind}`}</Meta>
            {request.reason ? <p>{request.reason}</p> : null}
          </div>
          <div className={approval.decide}>
            {state === 'draft' ? (
              <HoldButton
                className={approval.bigBtn}
                data-testid="request-approve"
                disabled={approveBlock !== null}
                action={approveRequest}
                arg={requestId}
                onHeld={approve}
              >
                Approve
                <code className={approval.sha}>{(lock.seen ?? request).digest.slice(0, 7)}</code>
              </HoldButton>
            ) : null}
            {running ? (
              <HoldButton
                variant={example ? 'outline' : 'danger'}
                className={approval.bigBtn}
                data-testid="request-stop"
                disabled={example || busy}
                action={stopRequest}
                arg={requestId}
                onHeld={() => {
                  setAskedStop(null);
                  void act(() => adapter.stopRequest(requestId));
                }}
              >
                Stop request
              </HoldButton>
            ) : null}
            {running ? <Meta>{`Hold for 0.8 s. It stops ${requestId} and all its runs.`}</Meta> : null}
            {lock.changed ? (
              <div className={approval.lock} role="alert">
                <StateChip tone="wait">
                  <span className={approval.broke}>Locked: the request changed after you opened it.</span>
                </StateChip>
                <Btn action={takeDigest}>{`Judge ${request.digest.slice(0, 7)} now`}</Btn>
              </div>
            ) : example && !finished ? (
              <Meta>{DESKTOP_ONLY}</Meta>
            ) : state === 'draft' ? (
              <Meta>
                {approveBlock === TOO_OLD
                  ? 'No approval on an old copy. Read it again first.'
                  : (approveBlock ??
                    (asked ? 'Keep Approve pressed until the bar is full.' : 'Keep Approve pressed for 0.8 s.'))}
              </Meta>
            ) : null}
            {askedStop ? <p role="status">{askedStop}</p> : null}
            {note ? (
              <p role="status" data-testid="request-note">
                {note}
              </p>
            ) : null}
          </div>
        </header>
        {stale || watchProblem ? (
          <div className={styles.actions}>
            <Meta>{watchProblem ?? stale}</Meta>
            <Btn action={readAgain}>Read again</Btn>
          </div>
        ) : null}

        <RequestPath
          request={request}
          end={view}
          stop={(run) =>
            canStop(run) ? (
              <HoldButton
                variant={example ? 'outline' : 'danger'}
                disabled={example || busy}
                action={stopBranch}
                arg={run.run_id}
                onHeld={() => {
                  setAskedStop(null);
                  void act(() => adapter.stopBranch(run.run_id));
                }}
              >
                {runsBelow(request.runs, run.run_id).length
                  ? `Stop ${runsBelow(request.runs, run.run_id).length + 1} runs`
                  : 'Stop'}
              </HoldButton>
            ) : null
          }
        />

        {patch ? facts : null}
      </FreshPanel>

      {patch ? (
        outcome
      ) : (
        <div className={approval.side}>
          <FreshPanel title="Limits and use" source={source} maxAgeMs={REQUEST_MAX_AGE_MS} className={approval.fit}>
            {facts}
          </FreshPanel>
          {outcome}
        </div>
      )}
    </>
  );
}

const noResult = (kind: RequestKind) =>
  `No ${kind === 'report' ? 'report' : 'code change'} yet. It appears here when the request ends.`;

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

  const createDraft: NamedAction = {
    name: 'approval.createDraft',
    label: () => 'Create the draft. Nothing runs before you approve it',
    blocked: () => (example ? DESKTOP_ONLY : (problem ?? (busy ? 'The draft is on its way.' : null))),
    run: () => void send(),
  };
  useNamedActions([createDraft]);

  return (
    <FreshPanel
      hero
      title="New request"
      source={example ? { state: 'sample', asOf: null } : sourceOf(requests.list, false)}
      maxAgeMs={REQUEST_MAX_AGE_MS}
      data-testid="request-ask"
      className={`${approval.hero} ${approval.alone}`}
    >
      <header className={approval.answer} data-tone={problem ? 'idle' : 'wait'}>
        <div className={approval.said}>
          <h2 className={approval.verdict}>{problem ? 'Not ready' : 'Ready to create'}</h2>
          <p>{problem ?? 'Nothing runs until you approve the draft.'}</p>
        </div>
      </header>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!problem && !example && !busy) void send();
        }}
      >
        <label className={styles.field}>
          What do you want?
          <textarea rows={5} value={goal} onChange={(e) => setGoal(e.target.value)} />
        </label>
        <label className={styles.field}>
          Files it may touch, one per line
          <textarea rows={5} value={paths} spellCheck={false} onChange={(e) => setPaths(e.target.value)} />
        </label>
        <div className={styles.choices}>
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
        </div>
        <div className={styles.pair}>
          <label className={styles.field}>
            Repository
            <input value={repo} onChange={(e) => setRepo(e.target.value)} />
          </label>
          <label className={styles.field}>
            Base commit
            <input value={baseSha} spellCheck={false} onChange={(e) => setBaseSha(e.target.value)} />
          </label>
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
          <Btn
            type="submit"
            variant="chosen"
            className={approval.bigBtn}
            data-testid="request-send"
            disabled={Boolean(problem) || example || busy}
          >
            Create draft
          </Btn>
          <Meta>{example ? DESKTOP_ONLY : (problem ?? 'Ready to create.')}</Meta>
        </div>
        {note ? <p role="status">{note}</p> : null}
      </form>
    </FreshPanel>
  );
}
