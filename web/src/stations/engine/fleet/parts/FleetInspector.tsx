import { Panel, Spark } from '../../../../components/deck';
import { KeyValue, StateChip } from '../../../../components/kit/kit';
import { getGateMeta } from '../../../../data/engine';
import { resolveHarness, useEngineMap } from '../../../../data/engineMapStore';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { tokensFor } from '../../overview/overviewSample';
import styles from '../EngineFleetView.module.css';
import { sampleFor } from '../fleetOverview';
import { loadOf } from '../fleetRack';
import { gateTone, HarnessMark, sample as sampleSource, statusTone, statusWord } from './harnessBits';
import { Unknown } from './rackCells';

/** A dash in a record stands for "nobody wrote it down", so it is said in words. */
const given = (text: string | undefined) => (text && text !== '—' ? text : <Unknown />);

/** The tool in place A: who it is, what it does now, and its last lines. Read-only. */
export function FleetInspector() {
  const map = useEngineMap();
  const harness = resolveHarness(map.selectedHarnessId, map.overrides);
  const spec = HARNESS_SPECS.find((item) => item.id === harness.id);
  const sample = sampleFor(harness);
  const gate = getGateMeta(harness.gateState);
  const { context } = loadOf(harness);

  return (
    <Panel
      id="fleet-inspector"
      className={styles.details}
      aria-label="Tool detail"
      title="Tool A in detail"
      source={sampleSource()}
    >
      <div id="fleet-inspector-body" className={styles.detailsBody}>
        <section className={styles.identity} aria-label="Chosen tool">
          <div id="fleet-insp-orb-wrap">
            <HarnessMark harness={harness} size={20} />
          </div>
          <h3 id="fleet-insp-name">{harness.name}</h3>
          <StateChip tone={statusTone(harness)}>{statusWord(harness)}</StateChip>
          <p id="fleet-insp-role">{harness.role}</p>
        </section>

        <KeyValue
          rows={[
            [
              'Gate',
              <StateChip id="fleet-insp-gate-badge" tone={gateTone(gate.cls)}>
                {gate.label}
              </StateChip>,
            ],
            ['Task', harness.sampleTask === '—' ? <Unknown>no task</Unknown> : harness.sampleTask],
            ['Model', <span id="fleet-insp-model">{spec?.model || <Unknown />}</span>],
            ['Machine', <span id="fleet-insp-machine">{sample?.machine ?? <Unknown />}</span>],
            [
              'Limit',
              sample ? (
                `${sample.signedIn ? 'Signed in' : 'Signed out'} · ${
                  sample.used === null ? 'usage not reported' : `${sample.used} of ${sample.limit} used`
                }`
              ) : (
                <Unknown />
              ),
            ],
            ['Context', <span id="fleet-insp-context-value">{context === null ? <Unknown /> : `${context}%`}</span>],
            ['Workspace', <span id="fleet-insp-workspace-mode">{given(harness.workspaceMode)}</span>],
            ['Verifier', <span id="fleet-insp-verifier">{given(harness.verifierName)}</span>],
          ]}
        />

        <Spark
          label="Output tokens a day"
          values={sample?.signedIn ? tokensFor(harness.id) : []}
          unit="k"
          over="14 days"
          height={24}
        />

        <h3 className={styles.traceTitle}>Last lines</h3>
        <ul className={styles.trail}>
          {harness.sampleTrace.map((line) => (
            <li key={line}>{line}</li>
          ))}
          {harness.sampleTrace.length ? null : (
            <li>
              <Unknown />
            </li>
          )}
        </ul>
      </div>
    </Panel>
  );
}
