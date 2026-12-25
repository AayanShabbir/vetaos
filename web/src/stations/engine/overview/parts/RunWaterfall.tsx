import { useMemo, type KeyboardEvent } from 'react';
import { Panel } from '../../../../components/deck';
import { useCursor, type Cell } from '../../../../components/deck/cursor';
import { Frame } from '../../../../components/deck/Frame';
import { HEAT_CSS } from '../../../../components/deck/heat';
import { HeatKey } from '../../../../components/deck/HeatKey';
import { useWidth } from '../../../../components/deck/hooks';
import { timeTicks } from '../../../../components/deck/waterfallBins';
import { roundUp } from '../../../../components/deck/format';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { clockText, HOUR, isAlive, MINUTE, runSignal, type DeckRun } from '../overviewRuns';
import { beatCells, drawnTo, runLanes, type RunLane } from '../runWaterfallModel';
import type { OverviewRuns } from '../useOverviewRuns';
import styles from './RunWaterfall.module.css';

const LABEL = 'Runs, the last 60 minutes';
const COLUMNS = 60;
const NAME = 104;
/** A lane without a tool is named after its run, and that is longer. */
const LONG_NAME = 152;
/** What fits under the rest at 1440 by 900; a wide window is also taller. */
const MOST_LANES = 7;
const MOST_LANES_WIDE = 8;
/** The field keeps this height when fewer lanes are drawn, so the screen around it stays where it is. */
const LEAST_LANES = 5;
/** Room for the title of a run above its bar, and how wide a bar must be to carry one. */
const TITLED = 1800;
const TITLE_MIN = 96;
const CHAR = 7.3;

/** The height of the axis and the line under it, which an hour nobody read does not have. */
const UNREAD_FOOT = 24;

/** How a run ended or stands, when it is neither done nor failed: its own shape and its own word. */
const OPEN_STATES: Partial<Record<DeckRun['state'], string>> = {
  cancelled: '× cancelled',
  unknown: '? not known',
  stopping: 'stopping',
};
/** What the longest of these words needs. */
const WORD = 88;

const when = (run: DeckRun, now: number, zone: string | undefined, edge: string) => {
  const to = drawnTo(run, now);
  const end = run.end === null ? (to === null ? 'end not recorded' : edge) : clockText(run.end, zone);
  return `${clockText(run.start, zone)} to ${end}`;
};

function Bar({
  run,
  x,
  y,
  high,
  to,
  from,
  titled,
  room: space,
}: {
  run: DeckRun;
  x: (time: number) => number;
  y: number;
  high: number;
  from: number;
  to: number;
  titled: boolean;
  /** The width of the field. */
  room: number;
}) {
  const start = x(Math.max(from, run.start));
  const stop = x(Math.min(to, drawnTo(run, to) ?? run.start));
  const wide = Math.max(3, stop - start);
  const waits = run.waitsFrom === undefined ? null : x(Math.max(from, run.waitsFrom));
  const signal = runSignal(run);
  const mid = y + high / 2;
  const room = Math.floor(wide / CHAR);
  // A run that broke stops short of its end, and the last piece stands apart.
  const snap = Math.max(start + 2, stop - 12);
  const word = OPEN_STATES[run.state];
  // Inside the open bar when it fits there, else after it, else left to the cursor and the table.
  const wordAt = wide >= WORD + 8 ? start + 8 : stop + 8 + WORD <= space ? stop + 8 : null;
  return (
    <g data-tone={signal.tone} data-state={run.state} data-testid={`waterfall-run-${run.id}`}>
      {titled && wide >= TITLE_MIN ? (
        <text className={styles.title} x={start} y={y - 5}>
          {run.title.length > room ? `${run.title.slice(0, room - 1)}…` : run.title}
        </text>
      ) : null}
      {run.state === 'queued' ? (
        <rect className={styles.queued} x={start + 0.5} y={y + 0.5} width={Math.max(4, wide - 1)} height={high - 1} />
      ) : word ? (
        <>
          <rect className={styles.open} x={start + 0.5} y={y + 0.5} width={Math.max(4, wide - 1)} height={high - 1} />
          {wordAt === null ? null : (
            <text className={styles.openWord} x={wordAt} y={mid + 4}>
              {word}
            </text>
          )}
        </>
      ) : run.beat ? null : (
        <rect className={styles.plain} x={start} y={y} width={(waits ?? stop) - start || 3} height={high} />
      )}
      {waits !== null ? (
        <>
          <path className={styles.waits} d={`M${waits + (stop - waits > 128 ? 120 : 18)} ${mid - 0.5}H${stop - 1}M${stop - 0.5} ${y}v${high}`} />
          <path className={styles.waitMark} d={`M${waits + 9} ${mid - 4}l4 4l-4 4l-4-4z`} />
          {stop - waits > 128 ? (
            <text className={styles.waitWord} x={waits + 20} y={mid + 4}>
              waits for you
            </text>
          ) : null}
        </>
      ) : null}
      {run.state === 'failed' ? (
        <>
          <rect className={styles.gone} x={snap - 2} y={y - 1} width={stop - snap + 3} height={high + 2} />
          <path className={styles.break} d={`M${snap - 2} ${y - 2}l-4 ${high / 3}l4 ${high / 3}l-4 ${high / 3 + 4}M${stop - 4} ${y - 2}l-4 ${high / 3}l4 ${high / 3}l-4 ${high / 3 + 4}`} />
          <path className={styles.breakMark} d={`M${stop + 5} ${mid + 4}l4-8l4 8z`} />
          <text className={styles.breakWord} x={stop + 17} y={mid + 4}>
            broke
          </text>
        </>
      ) : null}
      {isAlive(run) && waits === null ? (
        <rect className={styles.head} x={stop - 3} y={y - 3} width="3" height={high + 6} />
      ) : null}
    </g>
  );
}

/**
 * Every run of the last hour, from its start to its end, on one time scale. The deck's Waterfall draws
 * readings on a canvas; this one draws runs: a start, an end, a wait and a break each have their own shape.
 */
export function RunWaterfall({
  read,
  runs,
  tool,
  onTool,
}: {
  read: OverviewRuns;
  runs: readonly DeckRun[] | null;
  tool: string | null;
  onTool: (id: string) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(1100);
  // The live picture moves on once a minute, so that it does not draw anew each second.
  const to = Math.ceil(read.now / MINUTE) * MINUTE;
  const from = to - HOUR;
  const all = useMemo(() => (runs ? runLanes(runs, HARNESS_SPECS, from, to) : []), [runs, from, to]);
  const titled = width >= TITLED;
  const lanes: readonly RunLane[] = all.slice(0, titled ? MOST_LANES_WIDE : MOST_LANES);
  const top = useMemo(
    () => roundUp(Math.max(0, ...lanes.flatMap((lane) => lane.runs.flatMap((run) => run.beat ?? [])))),
    [lanes],
  );
  const counted = lanes.some((lane) => lane.runs.some((run) => run.beat));

  const high = 12;
  const above = titled ? 20 : 4;
  const pitch = high + above + (titled ? 4 : 2);
  const name = lanes.some((lane) => !lane.tool) ? LONG_NAME : NAME;
  const room = Math.max(1, width - name);
  const rows = Math.max(LEAST_LANES, lanes.length);
  const height = rows * pitch;
  const x = (time: number) => Math.round(((time - from) / (to - from)) * room);
  const { ticks } = timeTicks(from, to, room, 160);
  // The end of the axis is always named; a tick too close to it gives way.
  const named = [...ticks.filter((tick) => room - x(tick) >= 64), to];

  const layers = HEAT_CSS.map((fill, step) => ({
    fill,
    d: lanes
      .flatMap((lane, row) =>
        lane.runs.flatMap((run) =>
          beatCells(run, from, to, top)
            .filter((cell) => cell.step === step)
            .map((cell) => {
              const left = x(cell.from);
              return `M${left} ${row * pitch + above}h${Math.max(1, x(cell.to) - left - 1)}v${high}H${left}z`;
            }),
        ),
      )
      .join(''),
  }));

  const at = ({ row, column }: Cell) => {
    const lane = lanes[row]!;
    const minute = from + column * MINUTE;
    const run = lane.runs.find(
      (item) => item.start < minute + MINUTE && (drawnTo(item, to) ?? item.start) >= minute,
    );
    return { lane, minute, run };
  };
  const describe = (cell: Cell) => {
    const { lane, minute, run } = at(cell);
    if (!run) return `${lane.label} ${clockText(minute, read.zone)}: no run`;
    const beat = run.beat?.[Math.floor((minute + MINUTE / 2 - run.start) / MINUTE)];
    const who = lane.label === run.title ? run.title : `${lane.label}, ${run.title}`;
    return `${who}: ${runSignal(run).word}, ${when(run, read.now, read.zone, read.edge)}${beat === undefined ? '' : `, ${beat} events at ${clockText(minute, read.zone)}`}`;
  };
  const { cell, field } = useCursor({
    label: `${LABEL}, cursor`,
    rows: lanes.length,
    columns: lanes.length ? COLUMNS : 0,
    locate: (px, py) =>
      px >= 0 && px < room && py >= 0 && py < lanes.length * pitch
        ? { row: Math.floor(py / pitch), column: Math.min(COLUMNS - 1, Math.floor((px / room) * COLUMNS)) }
        : null,
    describe,
  });
  const pick = (target: Cell | null) => {
    const id = target ? lanes[target.row]?.tool : null;
    if (id) onTool(id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return field.onKeyDown(event);
    event.preventDefault();
    pick(cell);
  };

  // An empty hour keeps its lines. An hour nobody read has the lanes too, but no times.
  const blank = (marks: readonly number[]) => (
    <svg className={styles.blank} style={{ left: name }} width={room} height={height} aria-hidden="true">
      <path className={styles.grid} d={marks.map((tick) => `M${Math.min(room - 1, x(tick)) + 0.5} 0V${height}`).join('')} />
      <path className={styles.track} d={Array.from({ length: rows }, (_, row) => `M0 ${row * pitch + above + high + 0.5}H${room}`).join('')} />
    </svg>
  );

  const total = all.reduce((sum, lane) => sum + lane.runs.length, 0);
  const summary = [
    `${total} ${total === 1 ? 'run' : 'runs'}`,
    all.length > lanes.length ? `${all.length - lanes.length} older ones not drawn` : null,
    runs && !counted && total ? 'events a minute are not known' : null,
    counted ? '1 cell = 1 min' : null,
    lanes.some((lane) => lane.tool) ? 'press a lane to filter' : null,
    read.source.state === 'stale' ? 'ends at the last read' : null,
  ];
  return (
    <Panel title={LABEL} source={read.source} className={styles.panel} data-testid="overview-waterfall">
      {runs ? (
        <Frame
          label={LABEL}
          text={
            <table>
              <caption>{LABEL}</caption>
              <thead>
                <tr>
                  <th scope="col">Lane</th>
                  <th scope="col">Run</th>
                  <th scope="col">Time</th>
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                {lanes.flatMap((lane) =>
                  lane.runs.map((run) => (
                    <tr key={run.id}>
                      <th scope="row">{lane.label}</th>
                      <td>{run.title}</td>
                      <td>{when(run, read.now, read.zone, read.edge)}</td>
                      <td>{runSignal(run).word}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          }
        >
          <div ref={ref} className={styles.field} style={{ height }}>
            {lanes.length ? (
              <>
                <div className={styles.names} style={{ width: name - 8 }} aria-hidden="true">
                  {lanes.map((lane, row) => (
                    <span
                      key={lane.id}
                      data-on={cell?.row === row || (tool !== null && lane.tool === tool) || undefined}
                      style={{ top: row * pitch + above + high / 2 - 8 }}
                      title={lane.label}
                    >
                      {lane.label}
                    </span>
                  ))}
                </div>
                <div
                  {...field}
                  onKeyDown={onKeyDown}
                  onClick={() => pick(cell)}
                  className={styles.plot}
                  style={{ left: name, width: room, height }}
                >
                  <svg width={room} height={height} aria-hidden="true">
                    <path
                      className={styles.grid}
                      d={ticks.map((tick) => `M${Math.min(room - 1, x(tick)) + 0.5} 0V${height}`).join('')}
                    />
                    <path
                      className={styles.track}
                      d={Array.from({ length: rows }, (_, row) => `M0 ${row * pitch + above + high + 0.5}H${room}`).join('')}
                    />
                    {layers.map((layer) => (layer.d ? <path key={layer.fill} d={layer.d} style={{ fill: layer.fill }} /> : null))}
                    {lanes.map((lane, row) =>
                      lane.runs.map((run) => (
                        <Bar
                          key={run.id}
                          run={run}
                          x={x}
                          y={row * pitch + above}
                          high={high}
                          from={from}
                          to={to}
                          titled={titled}
                          room={room}
                        />
                      )),
                    )}
                  </svg>
                  {cell ? (
                    <>
                      <span className={styles.hair} style={{ left: Math.round(((cell.column + 0.5) / COLUMNS) * room) }} />
                      <span
                        className={styles.box}
                        style={{
                          left: Math.round((cell.column / COLUMNS) * room) - 2,
                          top: cell.row * pitch + above - 2,
                          width: Math.round(room / COLUMNS) + 3,
                          height: high + 4,
                        }}
                      />
                    </>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                {blank(ticks)}
                <span className={styles.none} style={{ left: name + 8 }}>{tool ? 'No run of this tool in the last 60 minutes' : 'No run in the last 60 minutes'}</span>
              </>
            )}
          </div>
          <div className={styles.axis} style={{ marginLeft: name, width: room }} aria-hidden="true">
            {named.map((tick) => {
              const px = x(tick);
              return (
                <span key={tick} data-side={px < 24 ? 'start' : px > room - 24 ? 'end' : 'middle'} style={{ left: Math.min(room - 1, px) }}>
                  {tick === to ? read.edge : clockText(tick, read.zone)}
                </span>
              );
            })}
          </div>
          <div className={styles.foot} aria-hidden="true">
            <span className={styles.readout} data-on={cell ? '' : undefined}>
              {cell ? describe(cell) : summary.filter(Boolean).join(' · ')}
            </span>
            {counted ? <HeatKey top={`${top} events a minute`} /> : null}
          </div>
        </Frame>
      ) : (
        <div ref={ref} className={styles.field} style={{ height: height + UNREAD_FOOT }}>
          {blank([])}
          <span className={styles.none} style={{ left: name + 8 }}>
            not known
          </span>
        </div>
      )}
    </Panel>
  );
}
