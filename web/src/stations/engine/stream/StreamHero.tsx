import { useCallback, useMemo, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { pressAction } from '../../../actions/namedActions';
import { decimals, Panel, Tick, Waterfall, whole, type Reading, type Source, type WaterfallLane } from '../../../components/deck';
import { Segments } from '../../../components/kit/kit';
import type { StreamActions } from './EngineStreamView';
import type { GridCells } from './filter';
import { FAILED, tookText } from './lines';
import type { Seen } from './seen';
import type { Doing, StreamState, StreamStore } from './streamStore';
import styles from './Stream.module.css';

/** The panel and the waterfall have one name, so it is written once. */
const TITLE = 'Lines from every agent, over time';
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
function useSize() {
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

/** One lane without a reading: what an unknown source looks like. */
const NOTHING: WaterfallLane[] = [{ id: 'none', label: 'No source', readings: [] }];

interface Lane {
  /** Place in the list of tools or runs. */
  id: number;
  name: string;
  by: string | null;
  lines: number;
  failed: number;
  waits: number;
  doing: Doing;
  running: number;
}

const sum = (cells: Uint32Array, from: number, to: number) => {
  let total = 0;
  for (let index = from; index < to; index += 1) total += cells[index]!;
  return total;
};

function readLanes(state: StreamState, cells: GridCells | null, columns: number, most: number): Lane[] {
  const { by, names, doing, since, lines } = state;
  const list = by === 'tool' ? names.tools.map((name) => ({ name, by: null })) : names.runs;
  const lanes = list.map(({ name, by: who }, id): Lane => {
    const total = (plane: Uint32Array | undefined) => (plane ? sum(plane, id * columns, (id + 1) * columns) : 0);
    const busy = (what: Doing) =>
      by === 'run' ? Number(doing[id] === what) : doing.filter((one, run) => one === what && lines[since[run]!]?.tool === id).length;
    const running = busy('running');
    return {
      id,
      name,
      by: who,
      lines: total(cells?.lines),
      failed: total(cells?.failed),
      waits: total(cells?.waits),
      running,
      doing: running ? 'running' : busy('waits') ? 'waits' : 'quiet',
    };
  });
  // By run, only runs with lines in the time shown. The newest ones when there is no room for all.
  return by === 'tool' ? lanes : lanes.filter((lane) => lane.lines || state.question.runs?.has(lane.id)).slice(-most);
}

/** The place of the log in the time of the waterfall. */
function Playhead({ seen, from, to, plot, live }: { seen: Seen; from: number; to: number; plot: Plot; live: boolean }) {
  const time = useSyncExternalStore(seen.subscribe, seen.get);
  if (!time || time.to < from) return null;
  const x = (at: number) => Math.min(1, Math.max(0, (at - from) / (to - from))) * plot.width;
  const left = x(time.from);
  const width = Math.max(1, x(time.to) - left);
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
  const { by, span, now, question, lines, until, hits, names, doing, since, feed, loading } = state;
  const unknown = source.state === 'unknown';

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
  const lanes = useMemo(() => (unknown ? [] : readLanes(state, cells, columns, most)), [unknown, state, cells, columns, most]);
  const laneKey = lanes.map((lane) => lane.id).join();
  const laneHeight = Math.min(unknown ? 640 : lanes.length < 4 ? 160 : 72, Math.max(12, Math.floor((size.height - below) / Math.max(1, lanes.length)) - LANE_GAP));

  const heat = useMemo<WaterfallLane[]>(() => {
    if (unknown) return NOTHING;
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
  }, [cells, unknown, laneKey, by, names, columns, from, step, firstAt]);

  const picture = useMemo(
    () => <Waterfall label={TITLE} lanes={heat} from={from} to={to} step={step} unit="lines" laneHeight={laneHeight} />,
    [heat, from, to, step, laneHeight],
  );

  const marks = useMemo(() => {
    if (!plot || !cells || !lanes.length) return null;
    const pitch = plot.height / lanes.length;
    const wide = plot.width / columns;
    let failed = '';
    let waits = '';
    laneKey.split(',').forEach((id, row) => {
      for (let column = 0; column < columns; column += 1) {
        const cell = Number(id) * columns + column;
        const x = Math.round((column + 0.5) * wide);
        const y = Math.round((row + 0.5) * pitch - LANE_GAP / 2);
        if (cells.failed[cell]) failed += `M${x} ${y - 5}l6 10h-12z`;
        else if (cells.waits[cell]) waits += `M${x} ${y - 5}l5 5l-5 5l-5 -5z`;
      }
    });
    return { failed, waits };
  }, [plot, cells, lanes.length, laneKey, columns]);

  const failures = useMemo(() => {
    let count = 0;
    for (const place of hits) if (lines[place]!.kind === FAILED) count += 1;
    return count;
  }, [hits, lines]);
  const running = doing.filter((one) => one === 'running').length;
  const waiting = doing.filter((one) => one === 'waits').length;
  // Over the last minute of what is on the screen. The ledger does not hold enough to say.
  const rate = useMemo(() => {
    if (feed === 'ledger' || !until) return null;
    let count = 0;
    for (let index = until - 1; index >= 0 && lines[index]!.at > now - 60_000; index -= 1) count += 1;
    return count / 60;
  }, [feed, until, lines, now]);

  const chosenLanes = by === 'tool' ? question.tools : question.runs;
  const laneAction = by === 'tool' ? actions.byTool : actions.byRun;

  /** From a point on the waterfall to the line in the log: the failure under it, else the first line there. */
  const jump = (field: Element, x: number, y: number | null) => {
    const box = field.getBoundingClientRect();
    const column = Math.min(columns - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * columns)));
    const lane = y === null ? undefined : lanes[Math.floor(((y - box.top) / box.height) * lanes.length)];
    open(column, lane);
  };
  const open = (column: number, lane?: Lane) => {
    const start = from + column * step;
    const first = store.lineAt(start);
    if (first === null) return;
    let found = first;
    if (lane) {
      const wanted = cells?.failed[lane.id * columns + column] ? FAILED : null;
      for (let place = store.placeOfLine(first); place < hits.length; place += 1) {
        const line = lines[hits[place]!]!;
        if (line.at >= start + step) break;
        if ((by === 'tool' ? line.tool : line.run) === lane.id && (wanted === null || line.kind === wanted)) {
          found = hits[place]!;
          break;
        }
      }
    }
    pressAction(actions.goTo.name, String(found));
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
        <Fact mark="▸" value={unknown || loading ? null : running} word="running" tone="run" />
        <Fact mark="◆" value={unknown || loading ? null : waiting} word={waiting === 1 ? 'waits for you' : 'wait for you'} tone="wait" />
        <Fact mark="▲" value={unknown || loading ? null : failures} word="failed" tone="fail" />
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
                  <path className={styles.waits} d={marks?.waits} />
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
        <ul className={styles.lanes} aria-label={by === 'tool' ? 'Tools' : 'Runs'} style={{ height: plot?.height, marginTop: plot?.top }}>
          {lanes.map((lane) => {
            const run = by === 'run' ? lane.id : doing.findIndex((one, index) => one !== 'quiet' && lines[since[index]!]?.tool === lane.id);
            const began = lane.doing === 'quiet' ? null : lines[since[run]!]?.at;
            return (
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
                  <span className={styles.laneName}>
                    {lane.name}
                    {lane.by ? <span> {lane.by}</span> : null}
                  </span>
                  <span className={styles.laneState}>
                    {lane.doing === 'quiet' ? '' : lane.running > 1 ? `${lane.running} running` : lane.doing === 'waits' ? 'waits' : tookText(Math.max(0, now - (began ?? now)))}
                  </span>
                  <span className={styles.laneFailed}>{lane.failed ? `▲ ${whole(lane.failed)}` : ''}</span>
                  <span className={styles.laneLines}>{whole(lane.lines)}</span>
                </ActionButton>
              </li>
            );
          })}
        </ul>
      </div>
    </Panel>
  );
}
