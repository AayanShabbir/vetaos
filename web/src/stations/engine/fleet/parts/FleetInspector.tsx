import { KeyValue, Panel, StateChip } from '../../../../components/kit/kit';
import { getGateMeta } from '../../../../data/engine';
import { resolveHarness, useEngineMap } from '../../../../data/engineMapStore';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { sampleFor } from '../fleetOverview';
import { gateTone, HarnessMark, statusTone, statusWord } from './harnessBits';

export function FleetInspector() {
  const map = useEngineMap();
  const harness = resolveHarness(map.selectedHarnessId, map.overrides);
  const spec = HARNESS_SPECS.find((item) => item.id === harness.id);
  const sample = sampleFor(harness);
  const gate = getGateMeta(harness.gateState);
  const read = Number.parseInt(harness.sampleContextPct, 10);
  const contextPct = Number.isNaN(read) ? null : Math.max(0, Math.min(100, read));
  const location = !harness.location || /unavail/i.test(harness.location) ? '—' : harness.location;

  return (
    <Panel
      id="fleet-inspector"
      className={styles.details}
      aria-label="Harness detail"
      title="Harness detail"
      meta="Selected harness · read-only"
    >
      <div id="fleet-inspector-body" className={styles.detailsBody}>
        <section className={styles.identity} aria-label="Selected harness identity">
          <div id="fleet-insp-orb-wrap">
            <HarnessMark harness={harness} size={20} />
          </div>
          <div>
            <h3 id="fleet-insp-name">{harness.name}</h3>
            <p id="fleet-insp-role">{harness.role}</p>
          </div>
        </section>
        <div className={styles.chips}>
          <StateChip tone={statusTone(harness)} boxed>
            {statusWord(harness)}
          </StateChip>
          <StateChip id="fleet-insp-gate-badge" tone={gateTone(gate.cls)} boxed>
            {gate.label}
          </StateChip>
        </div>

        <KeyValue
          rows={[
            ['Machine', <span id="fleet-insp-machine">{sample?.machine ?? '—'}</span>],
            [
              'Login · limit',
              sample
                ? `${sample.signedIn ? 'Signed in' : 'Signed out'} · ${
                    sample.used === null ? 'usage not reported' : `${sample.used} of ${sample.limit} used`
                  }`
                : '—',
            ],
            ['Model', <span id="fleet-insp-model">{spec?.model || '—'}</span>],
            ['Region', <span id="fleet-insp-location">{location}</span>],
            ['Task', harness.sampleTask || '—'],
            ['Latency', <span id="fleet-insp-latency">{harness.sampleLatency || '—'}</span>],
            ['Heartbeat', harness.sampleHeartbeat || '—'],
            ['Context', <span id="fleet-insp-context-value">{contextPct === null ? '—' : `${contextPct}%`}</span>],
            ['Workspace', <span id="fleet-insp-workspace-mode">{harness.workspaceMode || '—'}</span>],
            ['Verifier', <span id="fleet-insp-verifier">{harness.verifierName || '—'}</span>],
          ]}
        />

        <h3 className={styles.traceTitle}>Trace</h3>
        <ul className={styles.trail}>
          {harness.sampleTrace.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
