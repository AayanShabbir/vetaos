import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { pressAction, registerActions, type NamedAction } from '../../../actions/namedActions';
import { whole, type Source } from '../../../components/deck';
import { Btn, Segments, type DiagnosticSource } from '../../../components/kit/kit';
import { LEDGER_MAX_LIMIT, type LedgerReadResult } from '../../../ledger/ledgerContract';
import { useLedger } from '../../../ledger/ledgerStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { useWide } from '../shared/useWide';
import { KINDS, linesText, lineText } from './lines';
import { SEARCH_ID, StreamFilterBar } from './StreamFilterBar';
import { StreamHero } from './StreamHero';
import { StreamLog } from './StreamLog';
import { StreamNothing } from './StreamNothing';
import { StreamFailures, StreamLinePanel } from './StreamSide';
import { createStreamStore, isAny, pickedPlaces, sameRead, type Feed, type StreamState, type StreamStore } from './streamStore';
import { createSeen } from './seen';
import styles from './Stream.module.css';

// One for the app: another tab does not lose the lines, the filter or a pause.
let shared: StreamStore | null = null;
const sharedStore = () => (shared ??= createStreamStore());

const SAMPLE: Source = { state: 'sample', asOf: null };

function sourceOf(state: StreamState, ledger: ReturnType<typeof useLedger>): Source {
  if (state.feed === 'sample') return SAMPLE;
  if (state.loading) return { state: 'unknown', asOf: null, reason: 'The lines of the Engine ledger are being read.' };
  const { ledgerReadStatus: status, ledgerResult: result } = ledger;
  const { read } = state;
  if (read && 'runs' in read) {
    // In a pause an older read is on the screen. It keeps its own age and is not live, whatever came in since.
    return { state: result?.state === 'live' && sameRead(result, read) ? 'live' : 'stale', asOf: read.fetched_at };
  }
  const reason =
    status === 'denied'
      ? 'The Engine ledger does not let this app read.'
      : status === 'unavailable'
        ? 'The Engine ledger could not be read.'
        : 'The Engine ledger is not read yet.';
  return { state: 'unknown', asOf: null, reason };
}

/** What waits for the end of a pause. The ledger comes as whole reads and not line by line, so there it is a read. */
function heldText({ feed, held, loading, read }: StreamState, result: LedgerReadResult | null): string {
  if (feed === 'sample') return `${whole(held)} new ${held === 1 ? 'line' : 'lines'} kept`;
  if (loading || !result || sameRead(result, read)) return 'no newer read';
  return 'runs' in result ? 'a newer read waits' : 'the last read failed';
}

export type StreamActions = ReturnType<typeof makeActions>;

/** Every button of the screen by name. An argument is a word the owner can see: a tool, a run, a kind. */
function makeActions(store: StreamStore, say: (words: string) => void, refreshLedger: () => Promise<void>) {
  const tool = (name: string) => store.get().names.tools.indexOf(name);
  const run = (name: string) => store.get().names.runs.findIndex((one) => one.name === name);
  const noFailure = () => (store.failureAfter(-1) === null ? 'No line here failed' : null);
  const pause: NamedAction = {
    name: 'stream.pause',
    label: () => (store.get().pausedAt === null ? 'Hold the stream still. New lines are kept' : 'Go on with the stream'),
    blocked: () => {
      const { pausedAt, loading, count } = store.get();
      return pausedAt === null && !loading && !count ? 'There is no line to hold' : null;
    },
    run: store.pause,
  };
  const firstFailure: NamedAction = {
    name: 'stream.firstFailure',
    label: () => 'Go to the first failure',
    blocked: noFailure,
    run: () => store.goTo(store.failureAfter(-1)!),
  };
  const nextFailure: NamedAction = {
    name: 'stream.nextFailure',
    label: () => 'Go to the next failure',
    blocked: noFailure,
    run: () => store.goTo(store.failureAfter(store.get().chosen?.to ?? -1) ?? store.failureAfter(-1)!),
  };
  const goTo: NamedAction = {
    name: 'stream.goTo',
    label: (line) => `Go to line ${Number(line) + 1}`,
    blocked: (line) => (store.get().lines[Number(line)] ? null : 'There is no such line'),
    run: (line) => store.goTo(Number(line)),
  };
  const lookAt: NamedAction = {
    name: 'stream.lookAt',
    label: () => 'Show the lines from this time on',
    blocked: (at) => (Number.isFinite(Number(at)) && store.get().hits.length ? null : 'There is no line to show'),
    run: (at) => store.lookAt(Number(at)),
  };
  const newest: NamedAction = { name: 'stream.newest', label: () => 'Go to the newest line', run: store.newest };
  const search: NamedAction = {
    name: 'stream.search',
    label: () => 'Search the lines',
    run: () => document.getElementById(SEARCH_ID)?.focus(),
  };
  const kind: NamedAction = {
    name: 'stream.kind',
    label: (name) => `Show or leave out the type "${name}"`,
    blocked: (name) => (KINDS.some((one) => one === name) ? null : 'There is no such type'),
    run: (name) => store.toggleKind(KINDS.findIndex((one) => one === name)),
  };
  const byTool: NamedAction = {
    name: 'stream.tool',
    label: (name) => `Show or leave out the tool ${name}`,
    blocked: (name) => (tool(name) < 0 ? 'There is no such tool' : null),
    run: (name) => store.toggleTool(tool(name)),
  };
  const byRun: NamedAction = {
    name: 'stream.run',
    label: (name) => `Show or leave out ${name}`,
    blocked: (name) => (run(name) < 0 ? 'There is no such run' : null),
    run: (name) => store.toggleRun(run(name)),
  };
  const onlyRun: NamedAction = {
    name: 'stream.onlyRun',
    label: (name) => `Show only ${name}`,
    blocked: byRun.blocked,
    run: (name) => store.onlyRun(run(name)),
  };
  const clear: NamedAction = {
    name: 'stream.clear',
    label: () => 'Show every line again',
    blocked: () => (isAny(store.get().question) ? 'No filter is on' : null),
    run: store.clear,
  };
  const lanes: NamedAction = {
    name: 'stream.lanes',
    label: (by) => `One lane for each ${by}`,
    blocked: (by) => (by === 'tool' || by === 'run' ? null : 'Lanes are by tool or by run'),
    run: (by) => store.setBy(by as StreamState['by']),
  };
  const span: NamedAction = {
    name: 'stream.span',
    label: (time) => `Show ${time === 'all' ? 'all the time there is' : `the last ${time}`}`,
    blocked: (time) => (['10m', '1h', 'all'].includes(time) ? null : 'The time is 10m, 1h or all'),
    run: (time) => store.setSpan(time as StreamState['span']),
  };
  const feed: NamedAction = {
    name: 'stream.feed',
    label: (name) => `Read from the ${name}`,
    blocked: (name) => (name === 'sample' || name === 'ledger' ? null : 'There is no such feed'),
    run: (name) => store.pickFeed(name as Feed),
  };
  const readAgain: NamedAction = { name: 'stream.readAgain', label: () => 'Read the Engine ledger again', run: () => void refreshLedger() };
  const copy: NamedAction = {
    name: 'stream.copy',
    label: () => 'Copy the chosen lines, or all that match',
    blocked: () => {
      const [from, to] = pickedPlaces(store.get());
      return to > from ? null : 'There is no line to copy';
    },
    run: () => {
      const lines = store.copied();
      const { names } = store.get();
      const text = lines.map((line) => lineText(line, names)).join('\n');
      const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'));
      done.then(
        () => say(`Copied ${linesText(lines.length)}`),
        () => say('The clipboard is blocked'),
      );
    },
  };
  return { pause, firstFailure, nextFailure, goTo, lookAt, newest, search, kind, byTool, byRun, onlyRun, clear, lanes, span, feed, readAgain, copy };
}

const KEYS: Record<string, string> = {
  f: 'stream.firstFailure',
  F: 'stream.nextFailure',
  p: 'stream.pause',
  '/': 'stream.search',
};

/** Single keys of this screen. Like the shell's: never while typing, or under an open layer. */
function useKeys(blocked: boolean) {
  useEffect(() => {
    if (blocked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || event.isComposing || event.defaultPrevented) return;
      const target = event.composedPath()[0];
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"], dialog, [aria-modal="true"]'))
      ) {
        return;
      }
      const name = Object.hasOwn(KEYS, event.key) ? KEYS[event.key] : undefined;
      if (name && pressAction(name).ok) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blocked]);
}

/** Engine > Stream: every line of every agent. The waterfall says when and where, the log says what. */
export function EngineStreamView({ store: given }: { store?: StreamStore }) {
  const [store] = useState(() => given ?? sharedStore());
  const [seen] = useState(createSeen);
  const state = useSyncExternalStore(store.subscribe, store.get);
  const ledger = useLedger();
  const { commandPaletteOpen, spotlightOpen } = useStation();
  const wide = useWide();
  const [said, setSaid] = useState('');

  useEffect(() => store.open(), [store]);
  useEffect(
    () => store.readLedger(ledger.ledgerReadStatus, ledger.ledgerResult),
    [store, ledger.ledgerReadStatus, ledger.ledgerResult],
  );

  const { refreshLedger } = ledger;
  const actions = useMemo(() => makeActions(store, setSaid, refreshLedger), [store, refreshLedger]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);
  useEffect(() => {
    if (!said) return;
    const id = window.setTimeout(() => setSaid(''), 2000);
    return () => window.clearTimeout(id);
  }, [said]);
  useKeys(commandPaletteOpen || spotlightOpen);

  const source = sourceOf(state, ledger);
  // Nothing to filter or to list: one screen says why, in place of five empty panels.
  const nothing = !state.loading && state.count === 0;
  const runs = state.names.runs.length;
  const facts = state.loading
    ? 'Reading the lines'
    : source.state === 'unknown'
      ? 'Lines not known'
      : `${linesText(state.count)} · ${runs} ${runs === 1 ? 'run' : 'runs'}${state.feed === 'sample' ? ' · Example data' : runs >= LEDGER_MAX_LIMIT ? ', the most that one read holds' : ''}`;
  const paused = state.pausedAt !== null;
  const { filter } = state;
  const sources: DiagnosticSource[] = [
    {
      id: 'stream',
      name: 'Agent lines',
      tone: 'idle',
      state: 'No source yet',
      detail:
        'Nothing sends what agents say and do, line by line. The sample is a made-up session. The ledger knows only when a run started and how it ended.',
    },
    {
      id: 'filter',
      name: 'Filter',
      tone: filter?.reason ? 'wait' : 'ok',
      state: filter ? (filter.made === 'rust' ? 'Rust, in this browser' : 'Script, in this browser') : 'Loading',
      detail: filter?.reason
        ? `The Rust filter is not used: ${filter.reason}. The script gives the same answer.`
        : 'Runs on this machine. No line leaves it.',
    },
  ];

  return (
    <>
      <EnginePageHeading
        title="Stream"
        facts={facts}
        sources={sources}
        actions={
          <>
            <Segments
              ariaLabel="Where the lines come from"
              options={[
                { value: 'sample', label: 'Sample' },
                { value: 'ledger', label: 'Ledger' },
              ]}
              value={state.feed}
              onSelect={(feed) => pressAction(actions.feed.name, feed)}
            />
            <Btn action={actions.firstFailure} data-testid="stream-first-failure">
              First failure <kbd aria-hidden="true">f</kbd>
            </Btn>
            <Btn action={actions.pause} variant={paused ? 'chosen' : 'outline'} aria-pressed={paused} data-testid="stream-pause">
              {paused ? 'Go on' : 'Pause'} <kbd aria-hidden="true">p</kbd>
            </Btn>
          </>
        }
      />
      <div className={styles.screen} data-testid="stream-screen" data-paused={paused || undefined} data-nothing={nothing || undefined}>
        {nothing ? (
          <StreamNothing source={source} actions={actions} />
        ) : (
          <>
            <StreamHero store={store} state={state} source={source} actions={actions} seen={seen} />
            <StreamFilterBar state={state} actions={actions} said={said} onSearch={store.search} />
            <div className={styles.below}>
              <StreamLog store={store} state={state} held={heldText(state, ledger.ledgerResult)} source={source} actions={actions} seen={seen} wide={wide} />
              <div className={styles.side}>
                <StreamFailures state={state} source={source} actions={actions} />
                {state.chosen || wide ? <StreamLinePanel state={state} source={source} actions={actions} wide={wide} /> : null}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
