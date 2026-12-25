import { useMemo } from 'react';
import { Panel } from '../../../components/kit/kit';
import type { Signal, SourceState } from './contract';
import { WINDOW_DAYS, addDays, against, slots, sayRange, windowIndex } from './model';
import { DayAxis, dayText, dayUnderPointer } from './SignalView';
import { moveDay } from './dayKeys';
import { SourceTag } from './marks';
import styles from './Vitals.module.css';

/** Nights on the same days as the large view above it. Outside the usual a bar is hollow. */
export function SleepStrip({
  signal,
  end,
  source,
  day,
  onDay,
}: {
  signal: Signal;
  end: string;
  source: SourceState;
  day: string | null;
  onDay: (day: string) => void;
}) {
  const values = useMemo(() => slots(signal.series, end), [signal, end]);
  const { baseline } = signal;
  const known = signal.series.length > 0;
  const top = Math.max(9, baseline?.high ?? 0, ...values.map((v) => v ?? 0)) * 1.05;
  const y = (hours: number) => 100 - (hours / top) * 100;
  const shown = day ?? signal.latest?.day ?? end;
  const index = Math.min(WINDOW_DAYS - 1, Math.max(0, windowIndex(shown, end)));
  const pick = (i: number) => onDay(addDays(end, i - WINDOW_DAYS + 1));

  return (
    <Panel
      className={styles.sleep}
      title="Nights"
      meta={baseline ? `usual ${sayRange('sleep_hours', baseline.low, baseline.high)}` : 'usual not known'}
      aria-label="Nights"
      actions={<SourceTag state={known ? source : 'unknown'} />}
    >
      <div className={styles.plotFrame}>
        <div className={styles.yAxis} aria-hidden="true">
          {[0, 4, 8].map((h) => (
            <span key={h} style={{ top: `${y(h)}%` }}>
              {h} h
            </span>
          ))}
        </div>
        <div
          className={styles.plot}
          role="slider"
          tabIndex={0}
          aria-label="Sleep, night"
          aria-valuemin={1}
          aria-valuemax={WINDOW_DAYS}
          aria-valuenow={index + 1}
          aria-valuetext={dayText(signal, shown)}
          onKeyDown={(event) => moveDay(event, index, WINDOW_DAYS - 1, pick)}
          onPointerMove={(event) => pick(dayUnderPointer(event))}
          onPointerDown={(event) => pick(dayUnderPointer(event))}
        >
          <svg viewBox={`0 0 ${WINDOW_DAYS} 100`} preserveAspectRatio="none" aria-hidden="true">
            {baseline ? (
              <rect
                className={styles.band}
                x="0"
                width={WINDOW_DAYS}
                y={y(baseline.high)}
                height={y(baseline.low) - y(baseline.high)}
              />
            ) : null}
            {values.map((hours, i) =>
              hours === null ? (
                <path key={i} className={styles.noNight} d={`M${i + 0.5} 100V94`} />
              ) : (
                <rect
                  key={i}
                  className={['above', 'below'].includes(against(hours, signal)) ? styles.nightOut : styles.night}
                  x={i + 0.2}
                  width={0.6}
                  y={y(hours)}
                  height={100 - y(hours)}
                />
              ),
            )}
          </svg>
          {known ? null : <span className={styles.sparkNone}>no data</span>}
          <span className={styles.cursor} aria-hidden="true" />
        </div>
        <DayAxis end={end} />
      </div>
      <div className={styles.readout}>
        <output>{dayText(signal, shown)}</output>
        {baseline ? (
          <span className={styles.legend} aria-hidden="true">
            <i data-key="night" /> usual <i data-key="out" /> outside
          </span>
        ) : null}
      </div>
    </Panel>
  );
}
