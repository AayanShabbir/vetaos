import { memo, useCallback, useMemo } from 'react';
import { drawGap, HEAT_STEPS, heatColors, heatStep } from './heat';
import { useCanvas, type Draw } from './canvas';
import { useCursor, type Cell } from './cursor';
import { NOT_KNOWN, roundUp, say, sayScale, spanText, whole, type Format } from './format';
import { Frame } from './Frame';
import { HeatKey } from './HeatKey';
import { useWidth } from './hooks';
import {
  binLanes,
  NO_BINS,
  stepsIn,
  timeTicks,
  type Bins,
  type WaterfallLane,
} from './waterfallBins';
import styles from './Waterfall.module.css';

export type { WaterfallLane, WaterfallReading } from './waterfallBins';

const DAY = 86_400_000;
const NAME = 104;
const TIGHT = 360;
const SMALLEST_CELL = 3;

function timeFormat(step: number, timeZone: string | undefined): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    ...(step >= DAY
      ? { day: 'numeric', month: 'short' }
      : {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
          ...(step < 60_000 ? { second: '2-digit' } : {}),
        }),
  });
}

const Summary = memo(function Summary({
  label,
  lanes,
  bins,
  unit,
  format,
}: {
  label: string;
  lanes: readonly WaterfallLane[];
  bins: Bins;
  unit: string;
  format: Format;
}) {
  return (
    <table>
      <caption>{label}, one line for each lane</caption>
      <thead>
        <tr>
          <th scope="col">Lane</th>
          <th scope="col">Lowest</th>
          <th scope="col">Highest</th>
          <th scope="col">Last</th>
          <th scope="col">Readings</th>
          <th scope="col">Missing</th>
        </tr>
      </thead>
      <tbody>
        {lanes.map((lane, index) => {
          const bin = bins.lanes[index];
          return (
            <tr key={lane.id}>
              <th scope="row">{lane.label}</th>
              <td>{say(bin?.low, unit, format)}</td>
              <td>{say(bin?.top, unit, format)}</td>
              <td>{say(bin?.last?.value, unit, format)}</td>
              <td>{bin ? whole(bin.readings) : NOT_KNOWN}</td>
              <td>{bin ? whole(bin.missing) : NOT_KNOWN}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
});

/**
 * Lanes by time. Each cell is one or more whole steps and shows the highest reading in it. A cell with
 * no reading shows the bare ground and a dotted line; a cell with some readings missing is cut short.
 */
export function Waterfall({
  label,
  lanes,
  from,
  to,
  step,
  max,
  unit = '',
  format = whole,
  laneHeight = 16,
  timeZone,
}: {
  label: string;
  /** Keep the same array while the readings stay the same: a new one is a new drawing. */
  lanes: readonly WaterfallLane[];
  /** Start and end of the time shown, in milliseconds since 1970. */
  from: number;
  to: number;
  /** Time between two readings, in milliseconds. This is what makes a missing one a gap. */
  step: number;
  /** Top of the scale. Without it, a round number above the highest reading. */
  max?: number;
  unit?: string;
  format?: Format;
  laneHeight?: number;
  /** IANA name. Without it, the time zone of the viewer. */
  timeZone?: string;
}) {
  const [ref, width, measured] = useWidth<HTMLDivElement>(640);
  const tight = width < TIGHT;
  const nameRoom = tight ? 0 : NAME;
  const above = tight ? 16 : 0;
  const pitch = laneHeight + above + (tight ? 8 : 4);
  const room = Math.max(1, width - nameRoom);
  const height = Math.max(1, lanes.length * pitch);

  const slots = Math.ceil((to - from) / step);
  // Few steps: cells with a line of ground between them. Many: one cell for each pixel.
  const spaced = slots * SMALLEST_CELL <= room;
  const bins = useMemo(
    () =>
      measured ? binLanes(lanes, from, to, step, spaced ? room / SMALLEST_CELL : room) : NO_BINS,
    [lanes, from, to, step, spaced, room, measured],
  );
  const { columns } = bins;
  const known = bins.lanes.some((lane) => lane.readings > 0);
  const top = max ?? roundUp(bins.top);
  const cellTime = bins.steps * step;
  const axis = useMemo(() => timeTicks(from, to, room, tight ? 64 : 96), [from, to, room, tight]);

  const draw = useCallback<Draw>(
    (context, ink, ratio) => {
      if (!columns) return;
      const snap = (value: number) => Math.round(value * ratio) / ratio;
      const at = (column: number) => snap((column * step * bins.steps * room) / (to - from));
      context.fillStyle = ink.line;
      for (const tick of axis.ticks) {
        const x = snap(((tick - from) / (to - from)) * room);
        for (let row = 0; row < bins.lanes.length; row += 1) {
          context.fillRect(x, row * pitch + above - 2, 1, laneHeight + 4);
        }
      }
      const colors = heatColors(context, ink);
      const gap = spaced ? 1 : 0;
      // Whole layers of one shade at a time: changing the shade is the slow part.
      const layers: number[][] = colors.map(() => []);
      bins.lanes.forEach((lane, row) => {
        const y = row * pitch + above;
        for (let column = 0; column < columns;) {
          const shade = heatStep(lane.high[column], top);
          const full = lane.filled[column]! >= stepsIn(bins, column);
          let end = column + 1;
          // Neighbours of one shade are one rectangle.
          while (
            end < columns &&
            (!spaced || shade < 0) &&
            heatStep(lane.high[end], top) === shade &&
            (shade < 0 || lane.filled[end]! >= stepsIn(bins, end) === full)
          ) {
            end += 1;
          }
          const x = at(column);
          const wide = Math.min(room, at(end)) - x - gap;
          if (shade < 0) {
            context.clearRect(x, y, wide, laneHeight);
            drawGap(context, ink, x, y, wide, laneHeight);
          } else layers[shade]!.push(x, y, wide, full ? laneHeight : Math.round(laneHeight / 2));
          column = end;
        }
      });
      layers.forEach((boxes, shade) => {
        context.fillStyle = colors[shade]!;
        // Bloom belongs to a hero, and there only to its peaks.
        if (ink.glow && shade >= HEAT_STEPS - 1) {
          context.shadowColor = ink.ink;
          context.shadowBlur = 8 * ratio;
        }
        for (let i = 0; i < boxes.length; i += 4) {
          context.fillRect(boxes[i]!, boxes[i + 1]!, boxes[i + 2]!, boxes[i + 3]!);
        }
      });
      context.shadowBlur = 0;
    },
    [bins, columns, room, pitch, above, laneHeight, spaced, step, from, to, top, axis],
  );
  const canvas = useCanvas(room, height, draw);

  const cellWidth = columns ? (step * bins.steps * room) / (to - from) : room;
  const clockWithDay = useMemo(() => {
    const clock = timeFormat(Math.min(step, 3_600_000), timeZone);
    const day = timeFormat(DAY, timeZone);
    return (time: number) =>
      to - from > DAY ? `${day.format(time)} ${clock.format(time)}` : clock.format(time);
  }, [step, timeZone, from, to]);
  const axisClock = useMemo(() => timeFormat(axis.step, timeZone), [axis.step, timeZone]);

  const describe = ({ row, column }: Cell) => {
    const lane = bins.lanes[row]!;
    const value = lane.high[column]!;
    const filled = lane.filled[column]!;
    const steps = stepsIn(bins, column);
    const when = `${lanes[row]!.label} ${clockWithDay(from + column * cellTime)}`;
    if (Number.isNaN(value)) return `${when}: no reading`;
    const part = filled < steps ? `, ${filled} of ${steps} read` : '';
    return `${when}: ${steps > 1 && value > 0 ? 'at most ' : ''}${say(value, unit, format)}${part}`;
  };
  const { cell, field } = useCursor({
    label: `${label}, cursor`,
    rows: columns ? lanes.length : 0,
    columns,
    locate: (x, y) =>
      columns && x >= 0 && x < room && y >= 0 && y < height
        ? { row: Math.floor(y / pitch), column: Math.min(columns - 1, Math.floor(x / cellWidth)) }
        : null,
    describe,
  });

  const readings = bins.lanes.reduce((sum, lane) => sum + lane.readings, 0);
  const missing = bins.lanes.reduce((sum, lane) => sum + lane.missing, 0);
  return (
    <Frame
      label={label}
      className={styles.waterfall}
      data-tight={tight || undefined}
      text={<Summary label={label} lanes={lanes} bins={bins} unit={unit} format={format} />}
    >
      <div ref={ref} className={styles.field} style={{ height }}>
        <div
          className={styles.names}
          style={{ width: tight ? '100%' : NAME - 8 }}
          aria-hidden="true"
        >
          {lanes.map((lane, row) => (
            <span
              key={lane.id}
              title={lane.label}
              data-on={cell?.row === row || undefined}
              style={{ top: row * pitch, height: tight ? 16 : laneHeight }}
            >
              {lane.label}
            </span>
          ))}
        </div>
        <div {...field} className={styles.plot} style={{ left: nameRoom, width: room, height }}>
          <canvas ref={canvas} style={{ width: room, height }} aria-hidden="true" />
          {cell ? (
            <>
              <span
                className={styles.hair}
                style={{ left: Math.round((cell.column + 0.5) * cellWidth) }}
              />
              <span
                className={styles.box}
                style={{
                  left: Math.round(cell.column * cellWidth) - 2,
                  top: cell.row * pitch + above - 2,
                  width: Math.max(5, Math.round(cellWidth) + 3),
                  height: laneHeight + 4,
                }}
              />
            </>
          ) : null}
        </div>
      </div>
      <div className={styles.axis} style={{ marginLeft: nameRoom, width: room }} aria-hidden="true">
        {axis.ticks.map((tick) => {
          const x = ((tick - from) / (to - from)) * room;
          const side = x < 24 ? 'start' : x > room - 24 ? 'end' : 'middle';
          return (
            <span key={tick} data-side={side} style={{ left: Math.min(room - 1, Math.round(x)) }}>
              <span>{axisClock.format(tick)}</span>
            </span>
          );
        })}
      </div>
      <div className={styles.foot} aria-hidden="true">
        <span className={styles.readout} data-on={cell ? '' : undefined}>
          {cell
            ? describe(cell)
            : known
              ? `${whole(readings)} readings · ${whole(missing)} missing · 1 cell = ${spanText(cellTime)}`
              : NOT_KNOWN}
        </span>
        <HeatKey top={known ? sayScale(top, unit, format) : null} />
      </div>
    </Frame>
  );
}
