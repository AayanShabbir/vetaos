import { Panel } from '../../../../components/deck';
import { Meta, Meter } from '../../../../components/kit/kit';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { loadOf } from '../fleetRack';
import { HarnessMark, sample } from './harnessBits';
import { Unknown } from './rackCells';

/** Load, latency, queue and tools from the checked-in harness records, one line for each tool. */
export function FleetSample({ harnesses }: { harnesses: readonly HarnessProvenance[] }) {
  return (
    <Panel id="fleet-sample" title="Load and tools" source={sample()}>
      <ul className={styles.load} aria-label="Harness sample load">
        {harnesses
          .filter((h) => h.cluster !== 'unavailable')
          .map((h) => (
            <li key={h.id} data-harness={h.id}>
              <span className={styles.who}>
                <HarnessMark harness={h} />
                {canonicalHarnessName(h.name)}
              </span>
              <span className={styles.loadMeter}>
                {loadOf(h).load === null ? (
                  <Unknown>Load not known</Unknown>
                ) : (
                  <>
                    <Meter label={`${h.name} sample load`} value={h.sampleLoadPct} />
                    <span>Load {h.sampleLoadPct}%</span>
                  </>
                )}
              </span>
              <span>Latency {h.sampleLatency === '—' ? 'not known' : h.sampleLatency}</span>
              <Meta className={styles.loadTools}>{h.sampleTools}</Meta>
            </li>
          ))}
      </ul>
    </Panel>
  );
}
