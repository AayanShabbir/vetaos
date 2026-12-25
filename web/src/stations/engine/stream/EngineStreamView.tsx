import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { pressAction, registerActions, type NamedAction } from '../../../actions/namedActions';
import { whole, type Source } from '../../../components/deck';
import { Btn, Segments, type DiagnosticSource } from '../../../components/kit/kit';
import { useLedger } from '../../../ledger/ledgerStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { useWide } from '../shared/useWide';
import { KINDS, lineText } from './lines';
import { SEARCH_ID, StreamFilterBar } from './StreamFilterBar';
import { StreamHero } from './StreamHero';
import { StreamLog } from './StreamLog';
import { StreamFailures, StreamLinePanel } from './StreamSide';
import { createStreamStore, isAny, type Feed, type StreamState, type StreamStore } from './streamStore';
import { createSeen } from './seen';
import styles from './Stream.module.css';

// One for the app: another tab does not lose the lines, the filter or a pause.
let shared: StreamStore | null = null;
const sharedStore = () => (shared ??= createStreamStore());

const SAMPLE: Source = { state: 'sample', asOf: null };

function sourceOf(state: StreamState, ledger: ReturnType<typeof useLedger>): Source {
  if (state.feed === 'sample') return SAMPLE;
  const { ledgerReadStatus: status, ledgerResult: result } = ledger;
  if (result && 'runs' in result) return { state: result.state === 'live' ? 'live' : 'stale', asOf: result.fetched_at };
  const reason =
    status === 'denied'
      ? 'The Engine ledger does not let this app read.'
      : status === 'unavailable'
        ? 'The Engine ledger could not be read.'
        : 'The Engine ledger is not read yet.';
  return { state: 'unknown', asOf: null, reason };
}

export type StreamActions = ReturnType<typeof makeActions>;

/** Every button of the screen by name. An argument is a word the owner can see: a tool, a run, a kind. */
function makeActions(store: StreamStore, say: (words: string) => void) {
  const tool = (name: string) => store.get().names.tools.indexOf(name);
  const run = (name: string) => store.get().names.runs.findIndex((one) => one.name === name);
  const noFailure = () => (store.failureAfter(-1) === null ? 'No line here failed' : null);
  const pause: NamedAction = {
    name: 'stream.pause',
    label: () => (store.get().pausedAt === null ? 'Hold the stream still. New lines are kept' : 'Go on with the stream'),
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
  const copy: NamedAction = {
    name: 'stream.copy',
    label: () => 'Copy the chosen lines, or all that match',
    blocked: () => (store.get().hits.length ? null : 'There is no line to copy'),
    run: () => {
      const lines = store.copied();
      const { names } = store.get();
      const text = lines.map((line) => lineText(line, names)).join('\n');
      const done = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'));
      done.then(
        () => say(`Copied ${whole(lines.length)} ${lines.length === 1 ? 'line' : 'lines'}`),
        () => say('The clipboard is blocked'),
      );
    },
  };
  return { pause, firstFailure, nextFailure, goTo, newest, search, kind, byTool, byRun, onlyRun, clear, lanes, span, feed, copy };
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

  const actions = useMemo(() => makeActions(store, setSaid), [store]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);
  useEffect(() => {
    if (!said) return;
    const id = window.setTimeout(() => setSaid(''), 2000);
    return () => window.clearTimeout(id);
  }, [said]);
  useKeys(commandPaletteOpen || spotlightOpen);

  const source = sourceOf(state, ledger);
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
        facts={
          source.state === 'unknown'
            ? 'Lines not known'
            : `${whole(state.count)} lines · ${state.names.runs.length} runs${state.feed === 'sample' ? ' · Example data' : ''}`
        }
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
      <div className={styles.screen} data-testid="stream-screen" data-paused={paused || undefined}>
        <StreamHero store={store} state={state} source={source} actions={actions} seen={seen} />
        <StreamFilterBar state={state} unknown={source.state === 'unknown'} actions={actions} said={said} onSearch={store.search} />
        <div className={styles.below}>
          <StreamLog store={store} state={state} source={source} actions={actions} seen={seen} wide={wide} />
          <div className={styles.side}>
            <StreamFailures state={state} source={source} actions={actions} />
            {state.chosen || wide ? <StreamLinePanel state={state} source={source} actions={actions} wide={wide} /> : null}
          </div>
        </div>
      </div>
    </>
  );
}
