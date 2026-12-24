import { Meta, Panel, StateChip } from '../../../../components/kit/kit';
import { FLEET_DEMO_HISTORY } from '../../../../data/engine';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import { HARNESS_SAMPLE } from '../../overview/overviewSample';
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
  const roster = allHarnesses.filter((h) => h.cluster !== 'unavailable');

  return (
    <div id="fleet-history" className={styles.history} hidden={hidden}>
      <Panel className={styles.activity} title="Usage and sign-in" meta="Plan limit used · current task">
        <ul id="fleet-usage-list" className={styles.days} aria-label="Demo plan usage, sign-in and current task, by harness">
          {roster.map((harness) => {
            const facts = HARNESS_SAMPLE[harness.id];
            const used = facts?.used ?? null;
            return (
              <li key={harness.id} className={styles.day} data-selected={harness.id === selectedHarnessId || undefined}>
                <span className={styles.who}>
                  <HarnessMark harness={harness} />
                  <span>{canonicalHarnessName(harness.name)}</span>
                  <Meta className={styles.end}>{facts?.signedIn ? 'Signed in' : 'Signed out'}</Meta>
                </span>
                {used !== null && facts ? (
                  <>
                    <progress className={styles.meter} max={facts.limit} value={used} aria-label={`${harness.name} plan usage`} />
                    <Meta>
                      {used} of {facts.limit} used · {facts.machine}
                    </Meta>
                  </>
                ) : (
                  <Meta>Usage not reported · {facts?.machine ?? '—'}</Meta>
                )}
                <Meta className={styles.trace}>{harness.sampleTask}</Meta>
              </li>
            );
          })}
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
