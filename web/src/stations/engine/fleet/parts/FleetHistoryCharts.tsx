import { useMemo } from 'react';
import { Meta, Panel, StateChip } from '../../../../components/kit/kit';
import { FLEET_DEMO_HISTORY } from '../../../../data/engine';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { HarnessMark } from './harnessBits';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const SEGMENTS = [styles.segVerified, styles.segUnverified, styles.segBlocked];
const GATE_MAX = 25;

export interface FleetHistoryChartsProps {
  allHarnesses: HarnessProvenance[];
  selectedHarnessId: string;
  hidden: boolean;
}

export function FleetHistoryCharts({ allHarnesses, selectedHarnessId, hidden }: FleetHistoryChartsProps) {
  const { series, max } = useMemo(() => {
    const series = allHarnesses
      .filter((h) => h.cluster !== 'unavailable')
      .map((harness, i) => {
        // A harness with no latency reading gets no line: nothing is filled in for it.
        const base = Number.parseFloat(harness.sampleLatency);
        const values = base
          ? FLEET_DEMO_HISTORY.hours.map((_, j) =>
              Math.max(
                0,
                base + Math.sin(j / 6 + i) * 2 + Math.sin(j / 13 + i * 2) * 1.5 + Math.sin(j * 0.7 + i) * 0.35,
              ),
            )
          : null;
        return { harness, values };
      });
    const peak = Math.max(1, ...series.flatMap((s) => s.values ?? []));
    return { series, max: Math.ceil(peak / 20) * 20 };
  }, [allHarnesses]);

  return (
    <div id="fleet-history" className={styles.history} hidden={hidden}>
      <Panel
        className={styles.activity}
        title="Activity · last 24 h"
        meta={`Latency in ms, one scale 0–${max} · newest trace line`}
      >
        <ul
          id="fleet-latency-chart"
          className={styles.days}
          aria-label="Demo latency over 24 hours in milliseconds, by harness"
        >
          {series.map(({ harness, values }) => (
            <li
              key={harness.id}
              className={styles.day}
              data-selected={harness.id === selectedHarnessId || undefined}
            >
              <span className={styles.who}>
                <HarnessMark harness={harness} />
                <span>{canonicalHarnessName(harness.name)}</span>
                <Meta className={styles.end}>{harness.sampleLatency}</Meta>
              </span>
              {values ? (
                <svg viewBox={`0 0 ${values.length - 1} ${max}`} preserveAspectRatio="none" aria-hidden="true">
                  <polyline
                    points={values.map((v, x) => `${x},${(max - v).toFixed(1)}`).join(' ')}
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              ) : (
                <Meta className={styles.noLine}>Offline · no latency history</Meta>
              )}
              <Meta className={styles.trace}>{harness.sampleTrace.at(-1)}</Meta>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className={styles.gates} title="Gate outcomes · 7 days" meta="Runs per day, all harnesses">
        <div className={styles.legend}>
          <StateChip tone="ok">Verified</StateChip>
          <StateChip>Unverified</StateChip>
          <StateChip tone="fail">Blocked</StateChip>
        </div>
        <div
          id="fleet-gates-chart"
          className={styles.bars}
          role="img"
          aria-label="Demo gate outcomes by day in runs, stacked from zero"
        >
          {WEEKDAYS.map((day, i) => (
            <div key={day} className={styles.bar}>
              <Meta>{FLEET_DEMO_HISTORY.outcomes.reduce((sum, values) => sum + (values[i] ?? 0), 0)}</Meta>
              <div className={styles.stack}>
                {FLEET_DEMO_HISTORY.outcomes.map((values, j) => (
                  <span key={j} className={SEGMENTS[j]} style={{ height: `${((values[i] ?? 0) / GATE_MAX) * 100}%` }} />
                ))}
              </div>
              <Meta>{day}</Meta>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
