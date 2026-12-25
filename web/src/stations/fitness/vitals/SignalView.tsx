import { useMemo, type PointerEvent } from 'react';
import { Panel } from '../../../components/kit/kit';
import type { Signal, SourceState } from './contract';
import {
  NAMES,
  STATE_WORD,
  TREND_DAYS,
  WINDOW_DAYS,
  addDays,
  against,
  dotPath,
  gaps,
  linePath,
  longDay,
  say,
  sayChange,
  sayRange,
  scaleFor,
  shortDay,
  slotX,
  slots,
  ticks,
  trendLine,
  windowIndex,
} from './model';
import { moveDay } from './dayKeys';
import { Reading, SourceTag, StateMark, type Tone } from './marks';
import styles from './Vitals.module.css';

const TICK_DAYS = [4, 19, 34, 49, 64, 79];

/** What one day says, in words. */
export function dayText(signal: Signal, day: string): string {
  const found = signal.series.find((p) => p.day === day);
  if (!found) return `${longDay(day)}: no data`;
  const state = against(found.value, signal);
  const where = state === 'unknown' ? 'usual not known' : state === 'usual' ? 'usual' : `${STATE_WORD[state]} usual`;
  return `${longDay(day)}: ${say(signal.id, found.value)}, ${where}`;
}

export function dayUnderPointer(event: PointerEvent<HTMLElement>): number {
  const box = event.currentTarget.getBoundingClientRect();
  const share = box.width ? (event.clientX - box.left) / box.width : 0;
  return Math.min(WINDOW_DAYS - 1, Math.max(0, Math.floor(share * WINDOW_DAYS)));
}

export function DayAxis({ end }: { end: string }) {
  return (
    <div className={styles.dayAxis} aria-hidden="true">
      {TICK_DAYS.map((i) => (
        <span key={i} style={{ left: `${slotX(i)}%` }}>
          {shortDay(addDays(end, i - WINDOW_DAYS + 1))}
        </span>
      ))}
    </div>
  );
}

export function SignalView({
  signal,
  end,
  source,
  tone,
  day,
  onDay,
}: {
  signal: Signal;
  end: string;
  source: SourceState;
  tone: Tone;
  day: string | null;
  onDay: (day: string) => void;
}) {
  const { id, latest, baseline, state, trend, why } = signal;
  const plot = useMemo(() => {
    const values = slots(signal.series, end);
    const scale = scaleFor(signal, values);
    return {
      values,
      scale,
      path: linePath(values, scale.y),
      dots: dotPath(values, scale.y),
      holes: gaps(values),
      marks: ticks(scale.low, scale.high),
      trend: trendLine(signal, values),
    };
  }, [signal, end]);
  const { y } = plot.scale;
  const shown = day ?? latest?.day ?? end;
  const index = windowIndex(shown, end);
  const inside = Math.min(WINDOW_DAYS - 1, Math.max(0, index));
  const pick = (i: number) => onDay(addDays(end, i - WINDOW_DAYS + 1));
  const known = signal.series.length > 0;

  return (
    <Panel
      className={styles.view}
      title={NAMES[id]}
      aria-label={`${NAMES[id]}, large view`}
      meta={
        <span className={styles.legend} aria-hidden="true">
          {baseline ? (
            <>
              <i data-key="band" /> usual <i data-key="middle" /> middle
            </>
          ) : null}
          {plot.trend ? (
            <>
              <i data-key="trend" /> trend
            </>
          ) : null}
        </span>
      }
      actions={<SourceTag state={known ? source : 'unknown'} />}
    >
      <dl className={styles.facts}>
        <div>
          <dt>Last value{latest ? `, ${shortDay(latest.day)}` : ''}</dt>
          <dd>
            <Reading key={id} className={styles.bigValue} value={latest ? say(id, latest.value) : null} />
            <StateMark state={state} tone={tone} />
          </dd>
        </div>
        <div>
          <dt>Your usual</dt>
          <dd>{baseline ? sayRange(id, baseline.low, baseline.high) : 'Not known'}</dd>
          <dd className={styles.second}>
            {baseline ? `middle ${say(id, baseline.median)}, ${baseline.days} days` : 'none in the file'}
          </dd>
        </div>
        <div>
          <dt>{TREND_DAYS}-day trend</dt>
          <dd>{trend === null ? 'Not known' : sayChange(id, trend)}</dd>
          <dd className={styles.second}>
            {trend === null ? 'none in the file' : `over ${TREND_DAYS} days`}
          </dd>
        </div>
      </dl>
      <p className={styles.why}>{why}</p>
      <div className={styles.plotFrame}>
        <div className={styles.yAxis} aria-hidden="true">
          {known
            ? plot.marks.map((v) => (
                <span key={v} style={{ top: `${y(v)}%` }}>
                  {v.toLocaleString('en-US')}
                </span>
              ))
            : null}
        </div>
        <div
          className={styles.plot}
          role="slider"
          tabIndex={0}
          aria-label={`${NAMES[id]}, day`}
          aria-valuemin={1}
          aria-valuemax={WINDOW_DAYS}
          aria-valuenow={inside + 1}
          aria-valuetext={dayText(signal, shown)}
          onKeyDown={(event) => moveDay(event, inside, WINDOW_DAYS - 1, pick)}
          onPointerMove={(event) => pick(dayUnderPointer(event))}
          onPointerDown={(event) => pick(dayUnderPointer(event))}
        >
          <svg viewBox={`0 0 ${WINDOW_DAYS} 100`} preserveAspectRatio="none" aria-hidden="true">
            {known
              ? plot.marks.map((v) => <path key={v} className={styles.grid} d={`M0 ${y(v)}H${WINDOW_DAYS}`} />)
              : null}
            {baseline ? (
              <>
                <rect
                  className={styles.band}
                  x="0"
                  width={WINDOW_DAYS}
                  y={y(baseline.high)}
                  height={y(baseline.low) - y(baseline.high)}
                />
                <path className={styles.middle} d={`M0 ${y(baseline.median)}H${WINDOW_DAYS}`} />
              </>
            ) : null}
            <path className={styles.line} d={plot.path} />
            <path className={styles.dots} d={plot.dots} />
            {plot.trend ? (
              <path
                className={styles.trend}
                d={`M${WINDOW_DAYS - TREND_DAYS} ${y(plot.trend.from)}L${WINDOW_DAYS} ${y(plot.trend.to)}`}
              />
            ) : null}
          </svg>
          {plot.holes.map((hole) => (
            <span
              key={hole.from}
              className={styles.hole}
              aria-hidden="true"
              style={{ left: `${(hole.from / WINDOW_DAYS) * 100}%`, width: `${(hole.length / WINDOW_DAYS) * 100}%` }}
            >
              {hole.length > 6 ? <span>no data</span> : null}
            </span>
          ))}
          <span className={styles.cursor} aria-hidden="true" />
          {index === inside && plot.values[index] != null ? (
            <span
              className={styles.cursorDot}
              aria-hidden="true"
              style={{ left: `${slotX(index)}%`, top: `${y(plot.values[index])}%` }}
            />
          ) : null}
        </div>
        <DayAxis end={end} />
      </div>
      <div className={styles.readout}>
        <output>{dayText(signal, shown)}</output>
      </div>
    </Panel>
  );
}
