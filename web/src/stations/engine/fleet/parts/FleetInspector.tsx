import { Btn, KeyValue, Meter, Panel, SectionTitle, StateChip } from '../../../../components/kit/kit';
import { getGateMeta } from '../../../../data/engine';
import { resolveHarness, useEngineMap } from '../../../../data/engineMapStore';
import { RECENT_RUNS } from '../../../../data/engineProvenance';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { gateTone, HarnessMark, statusTone, statusWord } from './harnessBits';

export function FleetInspector({
  open,
  control,
  onToggle,
}: {
  open: boolean;
  /** The read-only view shows the same facts without any action. */
  control: boolean;
  onToggle: () => void;
}) {
  const map = useEngineMap();
  const harness = resolveHarness(map.selectedHarnessId, map.overrides);
  const spec = HARNESS_SPECS.find((item) => item.id === harness.id);
  const gate = getGateMeta(harness.gateState);
  const read = Number.parseInt(harness.sampleContextPct, 10);
  const contextPct = Number.isNaN(read) ? null : Math.max(0, Math.min(100, read));
  const location = !harness.location || /unavail/i.test(harness.location) ? '—' : harness.location;

  return (
    <Panel
      id="fleet-inspector"
      className={styles.details}
      data-collapsed={open ? 'false' : 'true'}
      aria-label="Fleet harness detail inspector"
      title="Harness inspector"
      actions={
        <Btn
          id="btn-toggle-fleet-inspector"
          variant="quiet"
          aria-expanded={open}
          aria-controls="fleet-inspector-body"
          aria-label={open ? 'Collapse fleet inspector' : 'Expand fleet inspector'}
          onClick={onToggle}
        >
          {open ? 'Hide' : 'Show'}
        </Btn>
      }
    >
      <div id="fleet-inspector-body" className={styles.detailsBody}>
        <div className={styles.detailsScroll}>
          <div id="fleet-insp-state-notice" hidden />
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
              ['Task', harness.sampleTask || '—'],
              ['Model', <span id="fleet-insp-model">{spec?.model || '—'}</span>],
              ['Region', <span id="fleet-insp-location">{location}</span>],
              ['Latency', <span id="fleet-insp-latency">{harness.sampleLatency || '—'}</span>],
              ['Heartbeat', harness.sampleHeartbeat || '—'],
              ['Repair budget', <span id="fleet-insp-repair-count">{harness.repairCount || '—'}</span>],
              ['Verifier', <span id="fleet-insp-verifier">{harness.verifierName || '—'}</span>],
              ['Workspace', <span id="fleet-insp-workspace-mode">{harness.workspaceMode || '—'}</span>],
              ['Queue', harness.sampleQueueSummary || '—'],
              ['Context', <span id="fleet-insp-context-value">{contextPct === null ? '—' : `${contextPct}%`}</span>],
            ]}
          />
          <div id="fleet-insp-context-fill">
            {contextPct === null ? null : <Meter label="Context window" value={contextPct} />}
          </div>

          <SectionTitle>Trace</SectionTitle>
          <ul className={styles.trail}>
            {harness.sampleTrace.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>

          <SectionTitle>Recent runs · all harnesses</SectionTitle>
          <ul className={styles.runs} aria-label="Recent runs">
            {RECENT_RUNS.map((run) => (
              <li key={`${run.time}-${run.title}`}>
                <time>{run.time}</time>
                <span title={run.title}>{run.title}</span>
                <StateChip tone={run.result === 'fail' ? 'fail' : 'ok'}>{run.result}</StateChip>
                <time>{run.dur}</time>
              </li>
            ))}
          </ul>
        </div>

        {control ? (
          <footer className={styles.actions}>
            {(
              [
                ['approve', 'Approve', 'Approve epistemic gate'],
                ['reject', 'Reject', 'Block epistemic gate'],
                ['pause', 'Pause', 'Pause harness'],
                ['dispatch', 'Dispatch', 'Dispatch workflow'],
              ] as const
            ).map(([action, label, title]) => (
              <Btn
                key={action}
                id={`btn-fleet-${action}`}
                variant={action === 'dispatch' ? 'chosen' : 'outline'}
                data-sim-action={action}
                title={title}
                onClick={() => map.applyHarnessAction(action)}
              >
                {label}
              </Btn>
            ))}
          </footer>
        ) : null}
      </div>
    </Panel>
  );
}
