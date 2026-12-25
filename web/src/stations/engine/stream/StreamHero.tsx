import { useCallback, useMemo, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { pressAction } from '../../../actions/namedActions';
import { decimals, Panel, Tick, Waterfall, whole, type Reading, type Source, type WaterfallLane } from '../../../components/deck';
import { Segments } from '../../../components/kit/kit';
import type { StreamActions } from './EngineStreamView';
import { fitsGrid, type GridCells } from './filter';
import { PAST_MARK, tookText } from './lines';
import type { Seen } from './seen';
import type { Doing, StreamState, StreamStore } from './streamStore';
import styles from './Stream.module.css';

/** The panel and the waterfall have one name, so it is written once. */
export const TITLE = 'Lines from every agent, over time';
const SPAN_MS = { '10m': 600_000, '1h': 3_600_000 } as const;
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600, 21_600, 86_400].map((seconds) => seconds * 1000);
/** Smallest width of a cell in pixels, so that a mark on it can be seen and hit. */
const CELL = 5;
/** The room the waterfall takes below its lanes: the axis and the key, which needs two lines when it is narrow. */
const belowLanes = (width: number) => (width < 640 ? 72 : 52);
const LANE_GAP = 4;
/** Room of the lane names inside the waterfall, only used to choose the time of one cell. */
const NAMES = 104;

/** Outer size of an element, in whole pixels. */
export function useSize() {
  const [size, setSize] = useState({ width: 1100, height: 320 });
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

interface Plot {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where the waterfall draws its cells, measured, so that nothing here has to know how it is laid out. */
function usePlot() {
  const [plot, setPlot] = useState<Plot | null>(null);
  const ref = useCallback((element: HTMLElement | null) => {
    const field = element?.querySelector('[role="slider"]');
    if (!element || !field || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => {
      const outer = element.getBoundingClientRect();
      const inner = field.getBoundingClientRect();
      setPlot({ left: inner.left - outer.left, top: inner.top - outer.top, width: inner.width, height: inner.height });
    });
    observer.observe(field);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, plot] as const;
}

interface Lane {
  /** Place in the list of tools or runs. */
  id: number;
  name: string;
  by: string | null;
  lines: number;
  /** Failures in the time shown that are still open, and those the run got past. */
  open: number;
  past: number;
  doing: Doing;
  running: number;
}

/** An open failure in the time shown, by its cell. */
interface Broken {
  lane: number;
  column: number;
}

const sum = (cells: Uint32Array, from: number, to: number) => {
  let total = 0;
  for (let index = from; index < to; index += 1) total += cells[index]!;
  return total;
};

/** A run that is at work, when the line that says so matches. It can have begun long before the time shown. */
function atWork({ lines, names, doing, since, question }: StreamState, run: number): boolean {
  // The ledger has one line for a run without an end, and that line says what the run does.
  const unended = names.runs[run]?.span?.to === null;
  if (doing[run] === 'quiet' && !unended) return false;
  const line = unended ? lines.find((one) => one.run === run) : lines[since[run]!];
  return line !== undefined && fitsGrid(line, names, question, 'run');
}

function readLanes(state: StreamState, cells: GridCells | null, broken: readonly Broken[], columns: number, most: number): { lanes: Lane[]; hidden: number } {
  const { by, names, doing, since, lines } = state;
  const list = by === 'tool' ? names.tools.map((name) => ({ name, by: null })) : names.runs;
  const lanes = list.map(({ name, by: who }, id): Lane => {
    const total = (plane: Uint32Array | undefined) => (plane ? sum(plane, id * columns, (id + 1) * columns) : 0);
    const busy = (what: Doing) =>
      by === 'run' ? Number(doing[id] === what) : doing.filter((one, run) => one === what && lines[since[run]!]?.tool === id).length;
    const running = busy('running');
    const open = broken.filter(({ lane }) => lane === id).length;
    return {
      id,
      name,
      by: who,
      lines: total(cells?.lines),
      open,
      past: Math.max(0, total(cells?.failed) - open),
      running,
      doing: running ? 'running' : busy('waits') ? 'waits' : 'quiet',
    };
  });
  if (by === 'tool') return { lanes, hidden: 0 };
  // By run, only runs that are at work or have lines in the time shown.
  const working = new Set(names.runs.flatMap((_, run) => (atWork(state, run) ? [run] : [])));
  const shown = lanes.filter(({ id, lines: some }) => some || working.has(id) || state.question.runs?.has(id));
  if (shown.length <= most) return { lanes: shown, hidden: 0 };
  // No room for all: those at work first, then the newest. The ledger does not promise an order, its lines have one.
  const byAge = state.feed === 'ledger' ? [...new Set(lines.map((line) => line.run))] : shown.map(({ id }) => id);
  const wanted = byAge.reverse().filter((id) => shown.some((lane) => lane.id === id));
  const kept = new Set([...wanted.filter((id) => working.has(id)), ...wanted.filter((id) => !working.has(id))].slice(0, most));
  return { lanes: shown.filter(({ id }) => kept.has(id)), hidden: shown.length - most };
}

/** The place of the log in the time of the waterfall. */
function Playhead({ seen, from, to, plot, live }: { seen: Seen; from: number; to: number; plot: Plot; live: boolean }) {
  const time = useSyncExternalStore(seen.subscribe, seen.get);
  if (!time || time.to < from) return null;
  const x = (at: number) => Math.min(1, Math.max(0, (at - from) / (to - from))) * plot.width;
  const left = x(time.from);
  const width = Math.max(1, x(time.to) - left);
  // A short log is in view as a whole. Then its place in the time says nothing.
  if (width > plot.width / 2) return null;
  return (
    <span
      className={styles.playhead}
      data-live={live || undefined}
      data-testid="stream-playhead"
      data-wide={width > 3 || undefined}
      style={{ left: Math.min(plot.width - 1, left), width, height: plot.height }}
    />
  );
}

function Fact({ mark, value, word, tone, format }: { mark?: string; value: Reading; word: string; tone?: string; format?: (value: number) => string }) {
  return (
    <span className={styles.fact} data-tone={value ? tone : undefined}>
      {mark ? <span aria-hidden="true">{mark}</span> : null}
      <strong>
        <Tick value={value} format={format} />
      </strong>
      <span>{word}</span>
    </span>
  );
}

/** What a lane does at this moment and for how long: the tool that a run is in, or the run that is in a tool. */
function nowText(lane: Lane, { by, doing, since, lines, names, now }: StreamState): string {
  if (lane.doing === 'quiet') return (by === 'run' && names.runs[lane.id]?.state) || '';
  if (lane.running > 1) return `${lane.running} running`;
  const run = by === 'run' ? lane.id : doing.findIndex((one, index) => one === lane.doing && lines[since[index]!]?.tool === lane.id);
  const line = lines[since[run]!];
  if (!line) return '';
  const where = lane.doing === 'waits' ? 'waits' : names.runs[run]?.state && by === 'run' ? 'running' : (by === 'run' ? names.tools[line.tool] : names.runs[run]?.name);
  return `${where} ${tookText(Math.max(0, now - line.at))}`;
}

export function StreamHero({
  store,
  state,
  source,
  actions,
  seen,
}: {
  store: StreamStore;
  state: StreamState;
  source: Source;
  actions: StreamActions;
  seen: Seen;
}) {
  const [sizeRef, size] = useSize();
  const [plotRef, plot] = usePlot();
  const { by, span, now, question, lines, until, names, doing, feed, loading, failures, open: openOnes } = state;

  const firstAt = until ? lines[0]!.at : now - SPAN_MS['10m'];
  const room = Math.max(CELL, size.width - NAMES);
  const long = span === 'all' ? Math.max(60_000, now - firstAt) : SPAN_MS[span];
  const step = STEPS.find((one) => (long / one) * CELL <= room) ?? STEPS[STEPS.length - 1]!;
  const to = (Math.floor(now / step) + 1) * step;
  const from = span === 'all' ? Math.floor(firstAt / step) * step : to - long;
  const columns = Math.round((to - from) / step);
  const lanesInAll = by === 'tool' ? names.tools.length : names.runs.length;

  // Once a second, not with each line: `now` is the beat. A new question is answered at once.
  const beat = useMemo(() => ({ now, question, loading, feed }), [now, question, loading, feed]);
  const cells = useMemo(
    () => (beat.loading || !lanesInAll ? null : store.grid({ by, lanes: lanesInAll, start: from, step, columns })),
    [store, beat, by, lanesInAll, from, step, columns],
  );
  const below = belowLanes(size.width);
  const most = Math.max(1, Math.floor((size.height - below) / (12 + LANE_GAP)));
  const broken = useMemo<Broken[]>(
    () =>
      [...openOnes].flatMap((place) => {
        const line = lines[place];
        const column = line ? Math.floor((line.at - from) / step) : -1;
        if (!line || column < 0 || column >= columns || !fitsGrid(line, names, question, by)) return [];
        return [{ lane: by === 'tool' ? line.tool : line.run, column }];
      }),
    [openOnes, lines, from, step, columns, names, question, by],
  );
  const { lanes, hidden } = useMemo(() => (loading ? { lanes: [], hidden: 0 } : readLanes(state, cells, broken, columns, most)), [loading, state, cells, broken, columns, most]);
  const laneKey = lanes.map((lane) => lane.id).join();
  // A few lanes share the room. Many stay slim.
  const tallest = Math.min(240, Math.max(72, Math.floor(480 / Math.max(1, lanes.length))));
  const laneHeight = Math.min(tallest, Math.max(12, Math.floor((size.height - below) / Math.max(1, lanes.length)) - LANE_GAP));

  const heat = useMemo<WaterfallLane[]>(() => {
    const ids = laneKey ? laneKey.split(',').map(Number) : [];
    const list = by === 'tool' ? names.tools : names.runs.map((run) => run.name);
    return ids.map((id) => ({
      id: String(id),
      label: list[id]!,
      readings: Array.from({ length: columns }, (_, column) => ({
        t: from + column * step,
        // Before the first line nobody was listening, so that is a gap and not a 0.
        value: cells && from + (column + 1) * step > firstAt ? cells.lines[id * columns + column]! : null,
      })),
    }));
  }, [cells, laneKey, by, names, columns, from, step, firstAt]);

  const picture = useMemo(
    () => <Waterfall label={TITLE} lanes={heat} from={from} to={to} step={step} unit="lines" laneHeight={laneHeight} />,
    [heat, from, to, step, laneHeight],
  );

  // The ledger knows no lines in between, but it knows from when to when a run was at work.
  const spans = useMemo(() => {
    if (!plot || by !== 'run' || !lanes.length) return '';
    const pitch = plot.height / lanes.length;
    const x = (at: number) => Math.round(Math.min(1, Math.max(0, (at - from) / (to - from))) * plot.width);
    return laneKey
      .split(',')
      .map((id, row) => {
        const time = names.runs[Number(id)]?.span;
        if (!time || time.to === undefined) return '';
        return `M${x(time.from)} ${Math.round((row + 0.5) * pitch - LANE_GAP / 2)}H${x(time.to ?? now)}`;
      })
      .join('');
  }, [plot, by, lanes.length, laneKey, names, from, to, now]);

  const marks = useMemo(() => {
    if (!plot || !cells || !lanes.length) return null;
    const pitch = plot.height / lanes.length;
    const wide = plot.width / columns;
    const isOpen = new Set(broken.map(({ lane, column }) => `${lane} ${column}`));
    let failed = '';
    let past = '';
    let waits = '';
    laneKey.split(',').forEach((id, row) => {
      for (let column = 0; column < columns; column += 1) {
        const cell = Number(id) * columns + column;
        const x = Math.round((column + 0.5) * wide);
        const y = Math.round((row + 0.5) * pitch - LANE_GAP / 2);
        if (isOpen.has(`${id} ${column}`)) failed += `M${x} ${y - 6}l7 12h-14z`;
        else if (cells.failed[cell]) past += `M${x} ${y - 5}l5.5 9.5h-11z`;
        else if (cells.waits[cell]) waits += `M${x} ${y - 5}l5 5l-5 5l-5 -5z`;
      }
    });
    return { failed, past, waits };
  }, [plot, cells, broken, lanes.length, laneKey, columns]);

  const still = failures.filter((place) => openOnes.has(place)).length;
  const running = doing.filter((one) => one === 'running').length;
  const waiting = doing.filter((one) => one === 'waits').length;
  // Over the last minute of what is on the screen. The ledger does not hold enough to say.
  const rate = useMemo(() => {
    if (feed === 'ledger' || !until) return null;
    let count = 0;
    // Only whole seconds, so that the number moves once a second and not with each line.
    for (let index = until - 1; index >= 0 && lines[index]!.at > now - 60_000; index -= 1) if (lines[index]!.at <= now) count += 1;
    // As it is shown: a change that nobody can read must not start the number moving.
    return Math.round(count / 6) / 10;
  }, [feed, until, lines, now]);

  const chosenLanes = by === 'tool' ? question.tools : question.runs;
  const laneAction = by === 'tool' ? actions.byTool : actions.byRun;

  /** From a point on the waterfall to the line in the log. An empty cell only moves the log to its time. */
  const jump = (field: Element, x: number, y: number | null) => {
    const box = field.getBoundingClientRect();
    const column = Math.min(columns - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * columns)));
    const lane = y === null ? undefined : lanes[Math.floor(((y - box.top) / box.height) * lanes.length)];
    open(column, lane);
  };
  const open = (column: number, lane?: Lane) => {
    const start = from + column * step;
    const found = store.lineIn(start, start + step, lane && ((line) => (by === 'tool' ? line.tool : line.run) === lane.id));
    if (found === null) pressAction(actions.lookAt.name, String(start));
    else pressAction(actions.goTo.name, String(found));
  };
  const fieldOf = (target: EventTarget) => (target instanceof Element ? target.closest('[role="slider"]') : null);
  const onPointerDown = (event: PointerEvent) => {
    const field = event.button === 0 ? fieldOf(event.target) : null;
    if (field) jump(field, event.clientX, event.clientY);
  };
  const onPointerMove = (event: PointerEvent) => {
    const field = event.buttons === 1 ? fieldOf(event.target) : null;
    if (field) jump(field, event.clientX, null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const field = event.key === 'Enter' ? fieldOf(event.target) : null;
    if (!field) return;
    event.preventDefault();
    const cell = Number(field.getAttribute('aria-valuenow'));
    open(cell % columns, lanes[Math.floor(cell / columns)]);
  };

  return (
    <Panel hero title={TITLE} source={source} className={styles.hero} data-testid="stream-hero">
      <div className={styles.facts}>
        <Fact mark="▸" value={loading ? null : running} word="running" tone="run" />
        <Fact mark="◆" value={loading || feed === 'ledger' ? null : waiting} word={waiting === 1 ? 'waits for you' : 'wait for you'} tone="wait" />
        <Fact mark="▲" value={loading ? null : still} word={still === 1 ? 'failure open' : 'failures open'} tone="fail" />
        <Fact mark={PAST_MARK} value={loading ? null : failures.length - still} word="got past" />
        <Fact value={rate} word="lines a second" format={decimals(1)} />
        <span className={styles.controls}>
          <Segments
            ariaLabel="One lane for each"
            options={[
              { value: 'tool', label: 'By tool' },
              { value: 'run', label: 'By run' },
            ]}
            value={by}
            onSelect={(next) => pressAction(actions.lanes.name, next)}
          />
          <Segments
            ariaLabel="Time shown"
            options={[
              { value: '10m', label: '10 min' },
              { value: '1h', label: '1 h' },
              { value: 'all', label: 'All' },
            ]}
            value={span}
            onSelect={(next) => pressAction(actions.span.name, next)}
          />
        </span>
      </div>
      <div className={styles.stage}>
        <div ref={sizeRef} className={styles.fall}>
          <div ref={plotRef} className={styles.fallIn} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onKeyDown={onKeyDown}>
            {picture}
            {plot && lanes.length ? (
              <div className={styles.over} style={{ left: plot.left, top: plot.top, width: plot.width, height: plot.height }} aria-hidden="true">
                {chosenLanes
                  ? lanes.map((lane, row) =>
                      chosenLanes.has(lane.id) ? null : (
                        <span key={lane.id} className={styles.veil} style={{ top: `${(row / lanes.length) * 100}%`, height: `${100 / lanes.length}%` }} />
                      ),
                    )
                  : null}
                <svg width={plot.width} height={plot.height}>
                  <path className={styles.span} d={spans} />
                  <path className={styles.waits} d={marks?.waits} />
                  <path className={styles.past} d={marks?.past} />
                  <path className={styles.failed} d={marks?.failed} />
                </svg>
                {lanes.map((lane, row) =>
                  lane.running ? (
                    <span key={lane.id} className={styles.edge} style={{ top: (row * plot.height) / lanes.length, height: laneHeight }} />
                  ) : null,
                )}
                <Playhead seen={seen} from={from} to={to} plot={plot} live={state.follow} />
              </div>
            ) : null}
          </div>
        </div>
        <div className={styles.lanes} style={{ paddingTop: plot?.top }}>
          <ul aria-label={by === 'tool' ? 'Tools' : 'Runs'} style={{ height: plot?.height }}>
            {lanes.map((lane) => (
              <li key={lane.id}>
                <ActionButton
                  className={styles.lane}
                  aria-pressed={chosenLanes?.has(lane.id) ?? false}
                  data-doing={lane.doing}
                  data-testid={`stream-lane-${lane.name}`}
                  title={laneAction.label(lane.name)}
                  action={laneAction}
                  arg={lane.name}
                >
                  <span className={styles.laneMark} aria-hidden="true">
                    {chosenLanes?.has(lane.id) ? '×' : lane.doing === 'running' ? '▸' : lane.doing === 'waits' ? '◆' : '·'}
                  </span>
                  <span className={styles.laneName}>{lane.by ?? (by === 'run' ? names.runs[lane.id]?.what : null) ?? lane.name}</span>
                  <span className={styles.laneState}>{nowText(lane, state)}</span>
                  <span className={styles.laneOpen}>{lane.open ? `▲ ${whole(lane.open)}` : ''}</span>
                  <span className={styles.lanePast}>{lane.past ? `${PAST_MARK} ${whole(lane.past)}` : ''}</span>
                  <span className={styles.laneLines}>{whole(lane.lines)}</span>
                </ActionButton>
              </li>
            ))}
          </ul>
          {lanes.length ? (
            <p className={styles.laneKey}>
              {hidden ? <span data-testid="stream-lanes-shown">{`${whole(lanes.length)}/${whole(lanes.length + hidden)} runs · `}</span> : null}
              <span aria-hidden="true">▲ open · {PAST_MARK} got past · lines</span>
            </p>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
