import { Chart } from '../../../../components/Chart';
import { KeyValue, Panel, StateChip } from '../../../../components/kit/kit';
import { ENGINE_SIGNAL_SAMPLE, type GateOutcome } from '../../../../data/engineSignals';
import { CHART_PALETTE } from '../../../../tokens/palette';
import styles from '../EngineOverviewView.module.css';
import { gateTone } from './tones';

const OUTCOME_LABEL: Record<GateOutcome, string> = {
  verified: 'Verified',
  unverified: 'Unverified',
  blocked: 'Blocked',
};

const OUTCOME_ORDER: GateOutcome[] = ['verified', 'unverified', 'blocked'];

export function OverviewSignalCard() {
  const sample = ENGINE_SIGNAL_SAMPLE;
  const latest = sample.values[sample.values.length - 1] ?? 0;

  return (
    <Panel
      aria-label="Signal"
      data-testid="overview-signal"
      title="Today"
      meta={`${sample.label} · last 24 h`}
      actions={
        <span className={styles.readout}>
          <strong>{latest}</strong> {sample.unit}/h latest
        </span>
      }
    >
      <div className={styles.chartBox}>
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
          classNames={{ frame: styles.chart }}
          testId="overview-signal-chart"
        />
      </div>

      <div className={styles.gates} aria-label="Gate history" title="Gate history">
        {sample.gates.map((gate) => (
          <span
            key={gate.id}
            data-outcome={gate.outcome}
            title={`${gate.task} · ${OUTCOME_LABEL[gate.outcome]}`}
          />
        ))}
      </div>

      <KeyValue
        rows={OUTCOME_ORDER.map((outcome) => [
          <StateChip key={outcome} tone={gateTone(outcome.toUpperCase())}>
            {OUTCOME_LABEL[outcome]}
          </StateChip>,
          sample.gates.filter((gate) => gate.outcome === outcome).length,
        ])}
      />
    </Panel>
  );
}
