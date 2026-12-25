import { useMemo, type CSSProperties } from 'react';
import { NOT_KNOWN, Panel, whole } from '../../../components/deck';
import { useCursor } from '../../../components/deck/cursor';
import { roundUp } from '../../../components/deck/format';
import { DAY, HOUR, loadOf } from '../fit/fit';
import { REASON_WORDS, sayDay } from '../fit/facts';
import { liftName } from '../fit/lifts';
import { REGION_NAMES } from '../fit/regions';
import { useSize } from '../body/useSize';
import type { Fitness } from '../useFitness';
import { RegionChoice } from './RegionChoice';
import styles from './Work.module.css';

const PAST = 28;
const AHEAD = 4;
const DAYS = PAST + AHEAD;
const LEFT = 48;
const RIGHT = 16;
const STEP = 4 * HOUR;

/**
 * The load model drawn with the owner's own days: each day's load, the two windows that make the
 * strain, and the recovery that comes back after each session. The far right is what is still to come
 * if nothing else is done.
 */
export function LoadTape({ fitness, hero }: { fitness: Fitness; hero?: boolean }) {
  const { day, end, ledger, region, source } = fitness;
  const [ref, { width, height }] = useSize<HTMLDivElement>({ width: 800, height: 360 });
  const reading = day.regions[region];

  const days = useMemo(
    () =>
      Array.from({ length: PAST }, (_, i) => {
        const to = end - (PAST - 1 - i) * DAY;
        const rows = ledger.window(to, DAY).filter((row) => loadOf(row, region) !== 0);
        const loads = rows.map((row) => loadOf(row, region));
        const isKnown = loads.every((load) => typeof load === 'number');
        const outside = (ledger.span(to) ?? -1) < 0;
        return {
          to,
          load: outside || !isKnown ? null : (loads as number[]).reduce((sum, load) => sum + load, 0),
          lifts: [...new Set(rows.map((row) => liftName(row.set.exercise)))],
        };
      }),
    [ledger, region, end],
  );
  const curve = useMemo(() => {
    const points: { at: number; value: number | null }[] = [];
    for (let at = end - PAST * DAY; at <= end + AHEAD * DAY; at += STEP) {
      const value = (ledger.span(at) ?? 0) < 14 * DAY ? null : ledger.recovery(region, at);
      points.push({ at, value: typeof value === 'number' ? value : null });
    }
    return points;
  }, [ledger, region, end]);

  const inner = width - LEFT - RIGHT;
  const x = (time: number) => LEFT + ((time - (end - PAST * DAY)) / (DAYS * DAY)) * inner;
  const now = x(end);
  const week = x(end - 7 * DAY);
  const barTop = 56;
  const split = Math.round(barTop + (height - barTop) * 0.52);
  const curveTop = split + 32;
  const foot = height - 24;
  const high = roundUp(Math.max(0, ...days.map((d) => d.load ?? 0)));
  const barY = (load: number) => split - (load / high) * (split - barTop);
  const curveY = (value: number) => foot - value * (foot - curveTop);
  const slot = inner / DAYS;

  const path = (from: number, to: number) => {
    let pen = false;
    return curve
      .filter((point) => point.at >= from && point.at <= to)
      .map(({ at, value }) => {
        if (value === null) {
          pen = false;
          return '';
        }
        const text = `${pen ? 'L' : 'M'}${x(at).toFixed(1)} ${curveY(value).toFixed(1)}`;
        pen = true;
        return text;
      })
      .join('');
  };

  const describe = ({ column }: { column: number }) => {
    const item = days[column]!;
    const what = item.load === null ? NOT_KNOWN : item.load ? `${whole(item.load)} kg × reps` : 'no load';
    return `${sayDay(item.to)}: ${what}${item.lifts.length ? `, ${item.lifts.join(', ')}` : ''}`;
  };
  const { cell, field } = useCursor({
    label: `${REGION_NAMES[region]}, load by day`,
    rows: 1,
    columns: PAST,
    locate: (at) => {
      const column = Math.floor(at / slot);
      return column >= 0 && column < PAST ? { row: 0, column } : null;
    },
    describe,
  });

  const { load_7d, load_28d_weekly, strain, reason } = reading;
  const say = (value: number | null) => (value === null ? NOT_KNOWN : whole(value));
  const brace = (from: number, to: number, y: number) =>
    `M${from + 1} ${y + 6}V${y}H${to - 1}V${y + 6}`;
  return (
    <Panel
      hero={hero}
      title={`Load and recovery, ${REGION_NAMES[region].toLowerCase()}`}
      source={source}
      className={styles.tape}
      data-testid="fitness-tape"
      actions={<RegionChoice fitness={fitness} />}
    >
      <p className={styles.sum}>
        <span>
          last 7 days <strong>{say(load_7d)}</strong>
        </span>
        <span aria-hidden="true">/</span>
        <span>
          usual week <strong>{say(load_28d_weekly)}</strong>
        </span>
        <span>/ 2 =</span>
        <span>
          strain <strong>{strain === null ? NOT_KNOWN : `${Math.round(strain * 100)}%`}</strong>
        </span>
        {reason && source.state !== 'unknown' ? <span className={styles.quiet}>{REASON_WORDS[reason]}</span> : null}
      </p>
      <div ref={ref} className={styles.plot}>
        <svg width={width} height={height} aria-hidden="true">
          <rect className={styles.zone} x={week} width={now - week} y={barTop - 8} height={foot - barTop + 8} />
          <path className={styles.brace} d={brace(x(end - PAST * DAY), now, 14)} />
          <text x={x(end - PAST * DAY) + 8} y="32">28 days make the usual week</text>
          <path className={styles.braceNow} d={brace(week, now, 36)} />
          <text className={styles.strong} x={now - 8} y="32" textAnchor="end">last 7 days</text>
          <g className={styles.axis}>
            <path d={`M${LEFT} ${split + 0.5}H${width - RIGHT}M${LEFT} ${foot + 0.5}H${width - RIGHT}`} />
            <path className={styles.faint} d={`M${LEFT} ${curveTop}H${width - RIGHT}M${LEFT} ${curveY(0.5)}H${width - RIGHT}`} />
            <text x={LEFT - 8} y={barTop + 4} textAnchor="end">{days.some((item) => item.load) ? (high >= 10_000 ? `${whole(high / 1000)}k` : whole(high)) : null}</text>
            <text x={LEFT - 8} y={split + 4} textAnchor="end">0</text>
            <text x={LEFT - 8} y={curveTop + 4} textAnchor="end">100%</text>
            <text x={LEFT - 8} y={foot + 4} textAnchor="end">0%</text>
            <text x={LEFT} y={curveTop - 10}>recovered</text>
          </g>
          {days.map((item, i) => {
            const left = LEFT + i * slot;
            const wide = Math.max(3, slot - 4);
            return item.load ? (
              <rect
                key={item.to}
                className={styles.load}
                data-now={i >= PAST - 7 || undefined}
                data-on={cell?.column === i || undefined}
                x={left + 2}
                width={wide}
                y={barY(item.load)}
                height={split - barY(item.load)}
              />
            ) : item.load === null ? (
              <path key={item.to} className={styles.gap} d={`M${left + 2} ${split - 3}h${wide}`} />
            ) : null;
          })}
          <path className={styles.curve} d={path(end - PAST * DAY, end)} />
          <path className={styles.ahead} d={path(end, end + AHEAD * DAY)} />
          {reading.recovery === null ? null : (
            <rect className={styles.dot} x={now - 3} y={curveY(reading.recovery) - 3} width="6" height="6" />
          )}
          <path className={styles.now} d={`M${now} 8V${foot}`} />
          <text className={styles.nowText} x={now + 6} y="20">now</text>
          {Array.from({ length: Math.floor(DAYS / 7) + 1 }, (_, i) => end - (PAST - i * 7) * DAY)
            .filter((time) => time < end)
            .map((time) => (
              <text key={time} x={x(time)} y={height - 4}>{sayDay(time).slice(4)}</text>
            ))}
          <text x={width - RIGHT} y={height - 4} textAnchor="end">+{AHEAD} days</text>
        </svg>
        <div
          {...field}
          className={styles.cursor}
          style={{ '--left': `${LEFT}px`, '--wide': `${slot * PAST}px`, '--down': `${split}px` } as CSSProperties}
        />
      </div>
      <p className={styles.readout}>
        {cell ? describe(cell) : 'Bars: load of a day in kg × reps. Line: recovery. Dashed: if nothing else is done.'}
      </p>
    </Panel>
  );
}
