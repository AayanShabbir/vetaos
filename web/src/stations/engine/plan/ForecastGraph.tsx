/**
 * The hero of Plan: the dependency graph on a time axis. What is done stands left of the start, in order
 * only. What is open lies right of it, to scale, on the wire of the critical path, down to the finish.
 * Without times it stays the same picture, in order only and without a finish.
 */
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Btn, Empty } from '../../../components/kit/kit';
import { depths, ProofMarks, proofText, statusOf, type FlowTask } from '../shared/FlowGraph';
import { doneBy, hoursText, loopsOf, missingOf, waitsForOwner, type Forecast, type KnownForecast, type StepForecast } from './planForecast';
import styles from './ForecastGraph.module.css';

/** Room for the words, in pixels. The type is mono, so a line is as long as its letters. */
const LETTER = 7.25;
const NODE_W = 68;
const NODE_H = 28;
const LEFT_MIN = 264;
const AXIS_H = 44;
const LINE = 16;
const CAPTION_H = 24;
const HEAD_H = 112;
const HEAD_W = 300;
/** The words of a step over its bar, and the least room one step needs: two lines, or one in a long plan. */
const LOOSE = { words: LINE * 2 + 8, foot: 10, row: 58, thin: 12, hist: 0.21 };
const DENSE = { words: LINE + 2, foot: 6, row: 29, thin: 6, hist: 0.14 };

const lengthOf = (text: string) => Math.ceil(text.length * LETTER);
/** Never 0% for something that happens, and never 100% for something that may not. */
function percent(share: number): string {
  const whole = Math.round(share * 100);
  if (share > 0 && whole === 0) return '<1%';
  return share < 1 && whole === 100 ? '>99%' : `${whole}%`;
}

/** How many lines the text takes in a mono column of `most` letters. */
function linesOf(text: string, most: number): number {
  let lines = 1;
  let used = 0;
  for (const word of text.split(' ')) {
    if (used && used + 1 + word.length > most) {
      lines += 1;
      used = word.length;
    } else used += (used ? 1 : 0) + word.length;
  }
  return lines;
}

interface Size {
  width: number;
  height: number;
}

/** The room the graph has. It keeps the fallback where nothing can be measured. */
function useSize(fallback: Size) {
  const [size, setSize] = useState(fallback);
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const read = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width && height) setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    read();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** A round step in hours, so that at most `most` ticks stand on the axis. */
function tickStep(hours: number, most: number): number {
  return [0.25, 0.5, 1, 2, 4, 6, 12, 24, 48, 96, 168].find((step) => hours / step <= most) ?? hours;
}

interface Row {
  task: FlowTask;
  /** Null when there is no time to draw by. The step then has a place in the order, and no length. */
  step: StepForecast | null;
  y: number;
  bar: number;
  x: number;
  end: number;
  late: number;
  /** Left edge and width of the words over the bar. */
  text: number;
  wide: number;
  second: string;
}

/** Null when the room is too small for this picture. */
function layoutWith(tasks: readonly FlowTask[], forecast: Forecast, { width, height }: Size, room: typeof LOOSE) {
  const known = forecast.state === 'known' ? forecast : null;
  const finished = forecast.state === 'done';
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const done = tasks.filter((task) => task.status === 'complete');
  const open = tasks.filter((task) => task.status !== 'complete');
  const depth = depths(tasks);
  const ranksOf = (list: readonly FlowTask[]) =>
    [...new Set(list.map((task) => depth.get(task.id)!))].sort((a, b) => a - b);
  const columns = ranksOf(done);
  const roomy = width >= 1600;

  const longest = Math.max(0, ...done.map((task) => lengthOf(task.title)));
  const named = roomy || finished;
  const share = Math.floor(width / Math.max(1, columns.length));
  const nodeW = finished
    ? Math.min(320, share - 32)
    : named
      ? Math.min(220, longest + 24, share - 20)
      : NODE_W;
  /** A finished step is as tall as its words. With room it also says what it was for. */
  const cardOf = (task: FlowTask, detail: boolean) => {
    const most = Math.floor((nodeW - 18) / LETTER);
    const more = detail ? linesOf(task.note ?? '', most) + 1 : roomy ? 1 : 0;
    return (1 + linesOf(task.title, most) + more) * LINE + (detail ? 24 : 16);
  };
  const right = width - 16;
  const start = finished ? right - 40 : Math.max(LEFT_MIN, Math.round(width * 0.22), columns.length * (nodeW + 20) + 20);
  if (right - (finished ? 0 : start) < 420 || (done.length && nodeW < NODE_W)) return null;

  // Without times every step in the order gets the same width.
  const ranks = ranksOf(open);
  const shown = known
    ? known.steps.map((step) => ({ task: byId.get(step.id)!, step, from: step.start, to: step.end, late: step.late }))
    : open
        .map((task) => ({ task, step: null, from: ranks.indexOf(depth.get(task.id)!) }))
        .map((item) => ({ ...item, to: item.from + 0.8, late: item.from + 0.8 }))
        .sort((a, b) => a.from - b.from);
  const span = known ? known.finish.last * 1.02 : Math.max(1, ranks.length);
  const hist = known ? Math.round(Math.min(280, Math.max(56, height * room.hist))) : 0;
  const floor = height - (known ? AXIS_H : 16);
  const words = (task: FlowTask) => {
    const waits = task.dependsOn.filter((id) => byId.get(id)?.status !== 'complete');
    if (waits.length) return `waits for ${waits.map((id) => (byId.has(id) ? id : `${id} (not in this plan)`)).join(', ')}`;
    return task.status === 'ready' ? 'Ready, waits for you' : statusOf(task.status).label;
  };
  const lines = shown.map(({ task, from }) => {
    const second = words(task);
    const marks = (task.acceptance?.length ?? 0) * 14 + 8;
    const name = lengthOf(`${task.id} ${task.title}`);
    const state = marks + lengthOf(`${proofText(task)}  0 ${second}`);
    const wide = (room === DENSE ? name + 8 + state : Math.max(name, state)) + 16;
    return { second, wide, most: from ? (width - wide - 8 - start) / from : Infinity };
  });
  // As wide as the room, and no wider than the words of the last steps allow.
  const scale = Math.min((right - start) / span, ...lines.map((line) => line.most));
  if (shown.length && scale <= 0) return null;
  const x = (hours: number) => Math.round(start + hours * scale);
  const headAt = known ? Math.min(x(known.finish.early) + 16, right - HEAD_W) : right - HEAD_W;
  const place = (top: number): Row[] => {
    const pitch = (floor - hist - top) / shown.length;
    const bar = Math.round(Math.min(56, Math.max(room.thin, pitch * 0.26)));
    const placed = shown.map(({ task, step, from, to, late }, i) => {
      const { second, wide } = lines[i]!;
      return {
        task,
        step,
        second,
        wide,
        bar,
        y: Math.round(top + i * pitch) + room.words,
        x: x(from),
        end: x(to),
        late: x(late),
        text: x(from) + 8,
      };
    });
    // The lit wire falls past the steps beside it. Their words stand clear of it, so it is never cut.
    const lit = (known?.path ?? []).map((id) => placed.find((row) => row.task.id === id)!);
    lit.slice(1).forEach((to, i) => {
      for (const row of placed) {
        const passes = row.y > lit[i]!.y && row.y < to.y && to.x > row.x && to.x < row.text + row.wide;
        if (passes && to.x + 8 + row.wide <= width) row.text = to.x + 8;
      }
    });
    return placed;
  };
  // The headline hangs in the empty corner over the last steps. Steps that reach into it move down.
  const free = (list: readonly Row[]) =>
    list.every(
      (row) =>
        (row.y - room.words >= HEAD_H || row.text + row.wide < headAt) && (row.y >= HEAD_H || row.late < headAt - 8),
    );
  let top = CAPTION_H;
  while (top < HEAD_H && !free(place(top))) top += 4;
  const rows = place(top);
  if (rows.length && (floor - hist - top) / rows.length < room.row) return null;

  // Left of the start: one column for each step deep.
  const gate = rows[0] ? rows[0].y + rows[0].bar / 2 : Math.round(height * 0.45);
  const pitch = finished ? (start - nodeW) / Math.max(1, columns.length - 1) : (start - 20) / Math.max(1, columns.length);
  const nodes = new Map<string, { x: number; y: number; h: number }>();
  const heads = columns.map((at) => done.filter((task) => depth.get(task.id) === at));
  const heightOf = (list: readonly FlowTask[], detail: boolean) =>
    list.reduce((sum, task) => sum + (finished ? cardOf(task, detail) : named ? 64 : NODE_H) + 8, -8);
  const lowest = height - 16;
  // A finished plan steps down to its finish, the way an open one does. Under the headline it starts lower.
  const topOf = (block: number, column: number) => {
    if (!finished) return Math.max(CAPTION_H, gate - block / 2);
    const least = column * pitch + nodeW > headAt - 16 ? HEAD_H : CAPTION_H;
    const share = columns.length > 1 ? column / (columns.length - 1) : 0.5;
    return Math.max(least, CAPTION_H + (lowest - CAPTION_H - block) * share);
  };
  const detail = finished && heads.every((list, i) => topOf(heightOf(list, true), i) + heightOf(list, true) <= lowest);
  heads.forEach((same, column) => {
    let y = Math.round(topOf(heightOf(same, detail), column));
    for (const task of same) {
      const h = heightOf([task], detail);
      nodes.set(task.id, { x: Math.round(column * pitch), y, h });
      y += h + 8;
    }
  });
  // What stands under the steps that are done; in a finished plan, under the first ones.
  const over = finished ? (heads[0] ?? []) : done;
  const doneFoot = Math.max(CAPTION_H, ...over.map((task) => nodes.get(task.id)!.y + nodes.get(task.id)!.h));
  const second = rows[1] ? rows[1].y - room.words : 0;
  return {
    known,
    rows,
    nodes,
    nodeW,
    start,
    right,
    x,
    span,
    hist,
    floor,
    headAt,
    gate,
    // With room, the list starts on the line of the second step.
    sideTop: roomy ? Math.max(doneFoot + 24, second) : doneFoot + 24,
    sideWidth: finished ? nodeW : Math.min(start, 640) - 32,
    roomy,
    named,
    detail,
    done,
    dense: room === DENSE,
    words: room.words,
    foot: room.foot,
  };
}

/** Two lines of words for a step where they fit, one in a long plan. */
const layout = (tasks: readonly FlowTask[], forecast: Forecast, size: Size) =>
  layoutWith(tasks, forecast, size, LOOSE) ?? layoutWith(tasks, forecast, size, DENSE);

type Layout = NonNullable<ReturnType<typeof layout>>;

/** One wire for each dependency. It runs level, then down where the next step starts. */
function wire(from: string, to: string, at: Layout): string {
  const b = at.rows.find((row) => row.task.id === to);
  const middleOf = (id: string) => at.nodes.get(id)!.y + at.nodes.get(id)!.h / 2;
  const by = b ? b.y + b.bar / 2 : middleOf(to);
  const a = at.rows.find((row) => row.task.id === from);
  if (a && b) {
    const ay = a.y + a.bar / 2;
    if (b.x >= a.end) return `M${a.end} ${ay}H${b.x}V${by}`;
    // Back to a step that stands before it: the two wait for each other.
    return `M${a.end} ${ay}h12V${a.y + a.bar + 14}H${b.x - 12}V${by}h12`;
  }
  // Done before what it should have waited for: back over the start.
  if (a) return `M${a.x} ${a.y + a.bar / 2}H${at.start - 6}V${by}H${at.nodes.get(to)!.x + at.nodeW}`;
  const x1 = at.nodes.get(from)!.x + at.nodeW;
  const y1 = middleOf(from);
  const x2 = b ? b.x : at.nodes.get(to)!.x;
  const turn = b ? at.start - 10 : x2 - 10;
  return y1 === by ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${turn}V${by}H${x2}`;
}

/** The whole range of the finish: how many draws end in each stretch of time. */
function Finish({ forecast, at }: { forecast: KnownForecast; at: Layout }) {
  const { draws, finish } = forecast;
  // Stretches of whole tenths of an hour, never thinner than 6 px.
  const pace = Math.max(0.1, Math.ceil((at.span * 60) / (at.right - at.start)) / 10);
  const bins = Array.from({ length: Math.ceil(at.span / pace) }, (_, i) => ({
    from: i * pace,
    share: doneBy(draws, (i + 1) * pace - 0.05) - doneBy(draws, i * pace - 0.05),
  }));
  const top = Math.max(...bins.map((bin) => bin.share));
  return (
    <g className={styles.finish}>
      {bins.map(({ from, share }) => {
        if (!share) return null;
        const left = at.x(from);
        const high = Math.max(1, Math.round((share / top) * (at.hist - 12)));
        return (
          <rect
            key={from}
            data-within={from >= finish.early - 0.05 && from <= finish.late + 0.05}
            x={left}
            y={at.floor - high}
            width={Math.max(1, at.x(from + pace) - left - 1)}
            height={high}
          />
        );
      })}
    </g>
  );
}

/** What stands beside a bar: as much of it as there is room for. */
function factsOf({ task, step }: Row, onPath: boolean, room: 'all' | 'some' | 'least'): string {
  if (!step) return '';
  const roomy = room === 'all';
  return [
    roomy ? [task.role, task.harness].filter(Boolean).join(' · ') : null,
    `takes ${hoursText(step.end - step.start)}`,
    roomy ? `slow run ${hoursText(step.late - step.start)}` : null,
    roomy ? `decides the finish in ${percent(step.critical)} of draws` : null,
    room !== 'least' && step.spare > 0.08 && !onPath ? `${hoursText(step.spare)} spare` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The mark of an open step. A diamond only when the owner is all it waits for. */
function markOf(task: FlowTask, tasks: readonly FlowTask[]) {
  const { tone, glyph } = statusOf(task.status);
  if (missingOf(task, tasks).length) return { tone: 'wait', glyph: '△' };
  return task.status === 'ready' && !waitsForOwner(task, tasks) ? { tone: 'idle', glyph: '○' } : { tone, glyph };
}

function labelOf(task: FlowTask): string {
  const all = task.acceptance;
  const proof = !all
    ? 'Pass conditions not known.'
    : all.length
      ? `${all.filter((item) => item.met).length} of ${all.length} pass conditions met.`
      : 'No pass conditions.';
  return `${task.id}: ${task.title}. ${statusOf(task.status).label}. ${proof}`;
}

export interface ForecastGraphProps {
  /** Keep the same array while the plan stays the same: a new one is a new layout. */
  tasks: readonly FlowTask[];
  forecast: Forecast;
  selectedId: string | null;
  /** The steps in the way of what is pointed at. Null when nothing is pointed at. */
  chain: ReadonlySet<string> | null;
  onPick: (id: string) => void;
  /** The step under the pointer or with focus, and null when there is none. */
  onPoint: (id: string | null) => void;
  /** Hangs in the top right corner. */
  headline: ReactNode;
  /** Stands under the steps that are done. */
  reason: ReactNode;
  /** Shown instead when the panel is too small for this picture. */
  small: ReactNode;
}

export function ForecastGraph({
  tasks,
  forecast,
  selectedId,
  chain,
  onPick,
  onPoint,
  headline,
  reason,
  small,
}: ForecastGraphProps) {
  const [ref, size] = useSize({ width: 868, height: 456 });
  const at = useMemo(() => layout(tasks, forecast, size), [tasks, forecast, size]);

  if (!at)
    return (
      <div ref={ref} className={styles.small}>
        <div className={styles.smallHead}>
          {headline}
          {reason}
        </div>
        {small}
      </div>
    );

  if (!tasks.length)
    return (
      <div ref={ref} className={styles.room}>
        <div className={styles.field} data-testid="plan-no-steps">
          <svg className={styles.drawing} width={size.width} height={size.height} aria-hidden="true">
            <path className={styles.gate} d={`M${at.start + 0.5} 0V${at.floor}`} />
            <path className={styles.base} d={`M0 ${at.floor + 0.5}H${at.right}`} />
            <path className={styles.wire} data-spare d={`M${at.start} ${at.gate}H${at.right}`} />
            <path
              className={styles.gateMark}
              d={`M${at.start} ${at.gate - 8}l8 8l-8 8l-8 -8zM${at.right - 8} ${at.gate - 8}l8 8l-8 8l-8 -8z`}
            />
          </svg>
          <span className={styles.caption} style={{ left: 0 }}>
            No step is done
          </span>
          <span className={styles.caption} style={{ left: at.start + 16 }}>
            No step is open
          </span>
          <div className={styles.headline} style={{ left: at.headAt }}>
            {headline}
          </div>
          <div className={styles.void} style={{ left: at.start + 16, top: at.gate + 32 }}>
            <Empty title="Nothing to finish yet">
              <p>A plan puts its steps here, from the start on the left to the finish on the right.</p>
              <p>The finish gets a time once every open step has past runs.</p>
            </Empty>
          </div>
        </div>
      </div>
    );

  const { known, rows, nodes, x, floor, start } = at;
  const path = known?.path ?? [];
  const lit = new Set(path);
  const loops = forecast.state === 'stuck' ? loopsOf(tasks) : [];
  const loopOf = (id: string) => loops.find((ids) => ids.includes(id));
  const drawn = new Set([...nodes.keys(), ...rows.map((row) => row.task.id)]);
  const edges = tasks.flatMap((task) =>
    task.dependsOn.filter((from) => drawn.has(from)).map((from) => ({ from, to: task.id })),
  );
  const follows = (from: string, to: string) => lit.has(from) && path.indexOf(to) === path.indexOf(from) + 1;
  // One unbroken line: through each bar on the path, down to the next, and down the middle finish.
  const critical = path.map((id) => rows.find((row) => row.task.id === id)!);
  const filament = known
    ? [
        `M${start} ${critical[0]!.y + critical[0]!.bar / 2}`,
        ...critical.slice(1).map((row) => `H${row.x}V${row.y + row.bar / 2}`),
        `H${x(known.finish.middle)}V${floor - 1}`,
      ].join('')
    : '';
  // Everything is done: what nothing waits for runs on to the finish.
  const needed = new Set(tasks.flatMap((task) => task.dependsOn));
  const ends = rows.length ? [] : at.done.filter((task) => !needed.has(task.id)).map((task) => nodes.get(task.id)!);
  const finishY = Math.max(0, ...ends.map((node) => Math.round(node.y + node.h / 2)));
  const pace = tickStep(at.span, Math.floor((at.right - start) / 72));
  const ticks = known ? Array.from({ length: Math.floor(at.span / pace) + 1 }, (_, i) => i * pace) : [];
  const held = rows.some((row) => waitsForOwner(row.task, tasks));
  const nodeProps = (task: FlowTask) => ({
    'data-testid': `flow-node-${task.id}`,
    'data-dim': (chain && !chain.has(task.id)) || undefined,
    'data-selected': selectedId === task.id,
    'aria-pressed': selectedId === task.id,
    onClick: () => onPick(task.id),
    onPointerEnter: () => onPoint(task.id),
    onPointerLeave: () => onPoint(null),
    onFocus: () => onPoint(task.id),
    onBlur: () => onPoint(null),
  });

  return (
    <div ref={ref} className={styles.room}>
      <div
        className={styles.field}
        role="group"
        aria-label="Steps on a time axis"
        data-testid="flow-graph"
        data-pointing={chain ? '' : undefined}
      >
        <svg className={styles.drawing} width={size.width} height={size.height} aria-hidden="true">
          <defs>
            <pattern id="plan-late" width="6" height="6" patternUnits="userSpaceOnUse">
              <path className={styles.hatch} d="M-1 1l2-2M0 6l6-6M5 7l2-2" />
            </pattern>
          </defs>

          {known ? (
            <>
              <rect
                className={styles.band}
                x={x(known.finish.early)}
                width={x(known.finish.late) - x(known.finish.early)}
                y={floor - at.hist}
                height={at.hist}
              />
              <path
                className={styles.bandEdge}
                d={`M${x(known.finish.early)} ${floor - at.hist}V${floor}M${x(known.finish.late)} ${floor - at.hist}V${floor}`}
              />
              <path className={styles.base} d={ticks.map((hours) => `M${x(hours) + 0.5} ${floor}v5`).join('')} />
              <Finish forecast={known} at={at} />
              <path className={styles.base} d={`M${start} ${floor + 0.5}H${at.right}`} />
            </>
          ) : null}
          {rows.length ? (
            <path className={styles.gate} data-held={held} d={`M${start + 0.5} 0V${floor + (known ? 6 : 0)}`} />
          ) : null}

          {rows.map(({ task, step, ...row }) => (
            <g
              key={task.id}
              className={styles.bar}
              data-tone={loopOf(task.id) ? 'fail' : markOf(task, tasks).tone}
              data-selected={selectedId === task.id}
              data-bare={!step || undefined}
            >
              {selectedId === task.id ? (
                <rect
                  className={styles.ground}
                  x={row.x}
                  y={row.y - at.words}
                  width={Math.max(row.late, row.text + row.wide) - row.x}
                  height={at.words + row.bar + at.foot}
                />
              ) : null}
              <rect
                className={styles.late}
                x={row.end}
                y={row.y + 0.5}
                width={Math.max(0, row.late - row.end)}
                height={row.bar - 1}
              />
              <rect
                className={styles.box}
                x={row.x + 0.5}
                y={row.y + 0.5}
                width={Math.max(1, row.end - row.x - 1)}
                height={row.bar - 1}
              />
              {step ? (
                <path
                  className={styles.runs}
                  d={step.runs.map((hours) => `M${x(step.start + hours) + 0.5} ${row.y + row.bar + (at.dense ? 1 : 3)}v${at.dense ? 4 : 5}`).join('')}
                />
              ) : null}
            </g>
          ))}

          {edges.map(({ from, to }) => (
            <g key={`${from}-${to}`} data-testid={`flow-edge-${from}-${to}`} data-critical={follows(from, to)}>
              <path
                className={styles.wire}
                data-done={nodes.has(from)}
                data-spare={(known && !nodes.has(from) && !follows(from, to)) || undefined}
                data-loop={loopOf(from)?.includes(to) || undefined}
                d={wire(from, to, at)}
              />
            </g>
          ))}
          {ends.length ? (
            <>
              {ends.map((node) => (
                <path
                  key={`${node.x} ${node.y}`}
                  className={styles.wire}
                  data-done="true"
                  d={`M${node.x + at.nodeW} ${Math.round(node.y + node.h / 2)}H${at.right - 20}V${finishY}H${at.right}`}
                />
              ))}
              <path className={styles.finishMark} d={`M${at.right - 8} ${finishY - 8}l8 8l-8 8l-8 -8z`} />
            </>
          ) : null}
          {known ? (
            <>
              <path
                className={styles.filament}
                data-testid="plan-critical-path"
                data-path={path.join(' ')}
                d={filament}
              />
              <path className={styles.finishMark} d={`M${x(known.finish.middle)} ${floor - 7}l6 7l-6 7l-6 -7z`} />
            </>
          ) : null}

          {/* What is in the way, over everything else and from the cause to what is pointed at. */}
          {chain ? (
            <g className={styles.chain} data-testid="plan-chain-wire">
              {edges
                .filter(({ from, to }) => chain.has(from) && chain.has(to))
                .map(({ from, to }) => (
                  <path key={`${from}-${to}`} pathLength={1} d={wire(from, to, at)} />
                ))}
              {rows
                .filter((row) => chain.has(row.task.id))
                .map((row) => (
                  <path key={row.task.id} pathLength={1} d={`M${row.x} ${row.y + row.bar / 2}H${row.end}`} />
                ))}
            </g>
          ) : null}
          {rows.length ? (
            <path className={styles.gateMark} data-held={held} d={`M${start} ${at.gate - 8}l8 8l-8 8l-8 -8z`} />
          ) : null}
        </svg>

        <span className={styles.caption} style={{ left: 0 }}>
          {at.done.length ? `${at.done.length} done, in order` : 'No step is done'}
        </span>
        {rows.length ? (
          <span className={styles.caption} style={{ left: start + 16 }}>
            {`${rows.length} open, ${known ? 'to scale' : 'in order, not to scale'}`}
          </span>
        ) : null}

        {at.done.map((task) => {
          const { x: left, y: top, h } = nodes.get(task.id)!;
          return (
            <Btn
              key={task.id}
              {...nodeProps(task)}
              className={styles.node}
              aria-label={labelOf(task)}
              title={at.named ? undefined : task.title}
              style={{ left, top, width: at.nodeW, height: h }}
            >
              <span>
                <span className={styles.tick}>✓</span> {task.id}
              </span>
              {at.named ? <span className={styles.nodeTitle}>{task.title}</span> : null}
              {at.detail && task.note ? <span className={styles.nodeNote}>{task.note}</span> : null}
              {at.roomy || at.detail ? (
                <span className={styles.nodeFoot}>
                  <ProofMarks of={task.acceptance ?? []} />
                  {`${proofText(task)} · ${task.role}`}
                </span>
              ) : null}
            </Btn>
          );
        })}

        {rows.map((row) => {
          const { task, step } = row;
          const { tone, glyph } = markOf(task, tasks);
          const times = step
            ? `Takes ${hoursText(step.end - step.start)} in the middle draw. On the critical path in ${percent(step.critical)} of draws.`
            : 'How long it takes is not known.';
          return (
            <Btn
              key={task.id}
              {...nodeProps(task)}
              className={styles.step}
              data-tone={tone}
              data-dense={at.dense || undefined}
              aria-label={`${labelOf(task)} ${row.second}. ${times}`}
              style={{
                left: row.x,
                top: row.y - at.words,
                width: Math.max(row.late, row.text + row.wide) - row.x,
                height: at.words + row.bar + at.foot,
                paddingLeft: row.text - row.x,
              }}
            >
              <span className={styles.name}>
                <span className={styles.id}>{task.id}</span>
                {task.title}
              </span>
              <span className={styles.second}>
                <ProofMarks of={task.acceptance ?? []} />
                <span>{proofText(task)}</span>
                <span className={styles.state}>{`${glyph} ${row.second}`}</span>
              </span>
            </Btn>
          );
        })}

        {rows.map((row) => {
          const left = row.late + 10;
          const most = row.y < HEAD_H ? at.headAt - 8 : at.right;
          const facts = (at.roomy ? (['all', 'some', 'least'] as const) : (['some', 'least'] as const))
            .map((room) => factsOf(row, lit.has(row.task.id), room))
            .find((text) => left + lengthOf(text) <= most);
          if (!facts) return null;
          return (
            <span
              key={row.task.id}
              className={styles.facts}
              data-dim={(chain && !chain.has(row.task.id)) || undefined}
              aria-hidden="true"
              style={{ left, top: row.y + row.bar / 2 - LINE / 2 }}
            >
              {facts}
            </span>
          );
        })}

        <div className={styles.headline} style={{ left: at.headAt }}>
          {headline}
        </div>
        <div
          className={styles.side}
          style={{ top: at.sideTop, bottom: size.height - floor + 8, width: at.sideWidth }}
        >
          {reason}
          {known ? (
            <ul className={styles.key} aria-label="Key">
              <li data-key="path">{`critical path in ${percent(known.pathShare)} of draws`}</li>
              <li data-key="late">slow run: 9 of 10 end before</li>
              <li data-key="run">one past run</li>
              <li data-key="draw">{`finishes of ${known.draws.length.toLocaleString('en-US')} draws`}</li>
            </ul>
          ) : null}
        </div>

        {known ? (
          <div className={styles.axis} style={{ top: floor + 8 }} aria-hidden="true">
            <span className={styles.axisName} style={{ width: start - 24 }}>
              hours of work
            </span>
            <span className={styles.axisName} style={{ width: start - 24, top: LINE }}>
              finished by then
            </span>
            {ticks.map((hours) => (
              <span
                key={hours}
                className={styles.axisTick}
                style={{ left: x(hours) }}
                data-held={(!hours && held) || undefined}
              >
                <span>{hours ? `+${hours} h` : 'start'}</span>
                <span>{percent(doneBy(known.draws, hours))}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {known ? (
        <p className="sr-only">
          {`Critical path: ${path.join(', then ')}, in ${percent(known.pathShare)} of draws. The middle draw finishes ${hoursText(known.finish.middle)} after the start.`}
        </p>
      ) : null}
    </div>
  );
}
