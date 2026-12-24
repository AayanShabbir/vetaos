import { Meta, Meter, Panel } from '../../../../components/kit/kit';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { HarnessMark } from './harnessBits';

/** Sample per-harness load, latency, queue, tools and trace from the checked-in harness records. */
export function FleetSample({ harnesses }: { harnesses: readonly HarnessProvenance[] }) {
  return (
    <Panel
      className={styles.samplePanel}
      id="fleet-sample"
      title="Harness load"
      meta="Sample · not a live read"
    >
      <ul className={styles.sampleList} aria-label="Harness sample load">
        {harnesses.map((h) => (
          <li key={h.id} className={styles.sampleRow} data-harness={h.id}>
            <div className={styles.sampleHead}>
              <span className={styles.sampleWho}>
                <HarnessMark harness={h} />
                {canonicalHarnessName(h.name)}
              </span>
              <span className={styles.sampleMetrics}>
                Latency {h.sampleLatency} · Queue {h.sampleQueue}
              </span>
            </div>
            <div className={styles.sampleMeters}>
              <span>
                <Meta>Load {h.sampleLoadPct}%</Meta>
                <Meter label={`${h.name} sample load`} value={h.sampleLoadPct} />
              </span>
              <span>
                <Meta>Context {h.sampleContextPct}</Meta>
                <Meter label={`${h.name} sample context used`} value={Number.parseInt(h.sampleContextPct, 10) || 0} />
              </span>
            </div>
            <Meta className={styles.sampleTools}>Tools: {h.sampleTools}</Meta>
            <ul className={styles.sampleTrail} aria-label={`${h.name} sample trace`}>
              {h.sampleTrace.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Meta>Per-harness numbers and trace come from the checked-in harness records. Sample, not live.</Meta>
    </Panel>
  );
}
