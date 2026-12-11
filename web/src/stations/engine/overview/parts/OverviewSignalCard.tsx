import { Chart } from '../../../../components/Chart';
import { CHART_PALETTE } from '../../../../tokens/palette';
import { ENGINE_SIGNAL_SAMPLE, type GateOutcome } from '../../../../data/engineSignals';
import styles from './OverviewSignal.module.css';

const OUTCOME_LABEL: Record<GateOutcome, string> = {
  verified: 'Verified',
  unverified: 'Unverified',
  blocked: 'Blocked',
};

const OUTCOME_ORDER: GateOutcome[] = ['verified', 'unverified', 'blocked'];

export function OverviewSignalCard() {
  const sample = ENGINE_SIGNAL_SAMPLE;
  const counts = OUTCOME_ORDER.map((outcome) => ({
    outcome,
    count: sample.gates.filter((gate) => gate.outcome === outcome).length,
  }));
  const total = sample.gates.length;
  const latest = sample.values[sample.values.length - 1] ?? 0;

  return (
    <section className={styles.card} aria-label="Signal" data-testid="overview-signal">
      <header className={styles.head}>
        <h2 className={styles.title}>Signal</h2>
        <span className={styles.meta}>{sample.label} · last 24 h</span>
        <span className={styles.readout}>
          <strong>{latest}</strong> {sample.unit}/h now
        </span>
        <span className={styles.sample} title="Sample data">
          {sample.provenance}
        </span>
      </header>

      <div className={styles.gates} aria-label="Gate history" title="Gate history">
        {sample.gates.map((gate) => (
          <span
            key={gate.id}
            className={`${styles.gate} ${styles[gate.outcome]}`}
            title={`${gate.task} · ${OUTCOME_LABEL[gate.outcome]}`}
          />
        ))}
      </div>

      <div className={styles.body}>
        <div className={styles.chartBlock}>
          <Chart
            spec={{
              kind: 'svg-line',
              label: sample.label,
              unit: sample.unit,
              labels: sample.labels,
              values: sample.values,
              digits: 0,
              nice: true,
              fill: true,
              accent: CHART_PALETTE.fleetLatencyActive,
            }}
            hideSummary
            classNames={{ frame: styles.chartFrame }}
            testId="overview-signal-chart"
          />
        </div>

        <div className={styles.breakdown}>
          <span className={styles.meta}>Gate outcomes</span>
          <ul className={styles.breakdownList}>
            {counts.map(({ outcome, count }) => (
              <li key={outcome} className={styles.breakdownRow}>
                <span className={`${styles.mark} ${styles[outcome]}`} aria-hidden="true" />
                <span className={styles.breakdownLabel}>{OUTCOME_LABEL[outcome]}</span>
                <span className={styles.breakdownCount}>{count}</span>
                <span className={styles.track} aria-hidden="true">
                  <i
                    className={styles[outcome]}
                    style={{ width: `${Math.round((count / Math.max(1, total)) * 100)}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
