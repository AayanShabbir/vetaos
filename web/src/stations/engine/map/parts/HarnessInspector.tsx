import { HarnessOrb } from '../../../../components/HarnessOrb';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { resolveHarness, useEngineMap } from '../../../../data/engineMapStore';
import { RECENT_RUNS, gateBadge } from '../../../../data/engineProvenance';
import { useStation } from '../../../../shell/useStation';
import styles from '../EngineMapView.module.css';

export function HarnessInspector() {
  const map = useEngineMap();
  const { selectEngineTab } = useStation();
  const harness = resolveHarness(map.selectedHarnessId, map.overrides);
  const spec = HARNESS_SPECS.find((item) => item.id === harness.id);
  const gate = gateBadge(harness.gateState);
  const contextPct = Math.max(0, Math.min(100, Number.parseInt(harness.sampleContextPct, 10) || 0));
  const location = !harness.location || /unavail/i.test(harness.location) ? '—' : harness.location;

  return (
    <aside
      id="harness-inspector"
      className={`harness-inspector ${styles.harnessInspector} ${styles.glass} ${styles.island}`}
      data-collapsed={map.inspectorCollapsed ? 'true' : 'false'}
      data-state="ready"
      aria-label="Harness provenance and runtime inspector"
    >
      <header className={styles.panelHeader}>
        <div className={styles.headingGroup}>
          <h2 className={styles.panelTitle}>Harness inspector</h2>
          <button
            id="btn-orbital-to-fleet"
            className={styles.fleetLink}
            type="button"
            onClick={() => {
              map.requestFleetControl();
              selectEngineTab('fleet');
            }}
          >
            Open in Fleet →
          </button>
        </div>
        <button
          id="btn-toggle-inspector"
          className={`${styles.ghostBtn} ${styles.toggleBtn}`}
          type="button"
          aria-expanded={!map.inspectorCollapsed}
          aria-controls="harness-inspector-body"
          aria-label={map.inspectorCollapsed ? 'Expand harness inspector' : 'Collapse harness inspector'}
          title={map.inspectorCollapsed ? 'Expand inspector' : 'Collapse inspector'}
          onClick={map.toggleInspector}
        >
          {map.inspectorCollapsed ? 'Show' : 'Hide'}
        </button>
      </header>
      <div id="harness-inspector-body" className={styles.panelBody}>
        <div className={styles.inspectorScroll}>
          <div id="inspector-state-notice" className={styles.stateNotice} hidden />
          <section className={styles.identity} aria-label="Selected harness identity">
            <div id="inspector-orb-wrap">
              {spec ? <HarnessOrb harness={spec} status={harness.holoStatus} size={64} /> : null}
            </div>
            <div className={styles.identityText}>
              <h3 id="inspector-name">{harness.name}</h3>
              <p id="inspector-role">{harness.role}</p>
              <span id="inspector-gate-badge" className={`${styles.engineStatus} ${gate.cls}`}>
                {`${gate.glyph} ${gate.label}`}
              </span>
            </div>
          </section>
          <dl className={styles.facts}>
            <div>
              <dt>Model</dt>
              <dd id="inspector-model" className={!spec?.model ? styles.isEmpty : undefined}>
                {spec?.model || '—'}
              </dd>
            </div>
            <div>
              <dt>Region</dt>
              <dd id="inspector-location" className={location === '—' ? styles.isEmpty : undefined}>
                {location}
              </dd>
            </div>
            <div>
              <dt>Latency</dt>
              <dd id="inspector-latency">{harness.sampleLatency || '—'}</dd>
            </div>
            <div>
              <dt>Repair budget</dt>
              <dd id="inspector-repair-count">{harness.repairCount || '0/3'}</dd>
            </div>
            <div>
              <dt>Verifier</dt>
              <dd id="inspector-verifier">{harness.verifierName || 'Codex'}</dd>
            </div>
            <div>
              <dt>Workspace</dt>
              <dd id="inspector-workspace-mode">{harness.workspaceMode || 'inherit'}</dd>
            </div>
          </dl>
          <section className={styles.usage} aria-label="Demo usage">
            <div className={styles.usageHeading}>
              <span>Quota today</span>
              <span>120k / 200k tokens · 60%</span>
            </div>
            <div className={styles.meter}>
              <span style={{ width: '60%' }} />
            </div>
            <div className={styles.usageHeading}>
              <span>Context window</span>
              <span id="inspector-context-value">{`${contextPct}k / 100k tokens · ${contextPct}%`}</span>
            </div>
            <div className={styles.meter}>
              <span id="inspector-context-fill" style={{ width: `${contextPct}%` }} />
            </div>
          </section>
          <section className={styles.runs} aria-label="Recent runs">
            <h3>Recent runs</h3>
            {RECENT_RUNS.map((run) => (
              <div key={`${run.time}-${run.title}`} className={styles.run}>
                <span>{run.time}</span>
                <span title={run.title}>{run.title}</span>
                <span className={`${styles.runResult} ${run.result === 'fail' ? styles.fail : styles.pass}`} aria-label={run.result}>
                  ●
                </span>
                <span>{run.dur}</span>
              </div>
            ))}
          </section>
        </div>
        <div className={styles.inspectorBottom}>
          <footer className={styles.actionFooter}>
            <div className={styles.actionGrid}>
              <button id="btn-orbital-approve" className={styles.actionBtn} type="button" title="Approve epistemic gate" onClick={() => map.applyHarnessAction('approve')}>
                Approve
              </button>
              <button id="btn-orbital-reject" className={styles.actionBtn} type="button" title="Block epistemic gate" onClick={() => map.applyHarnessAction('reject')}>
                Reject
              </button>
              <button id="btn-orbital-pause" className={styles.actionBtn} type="button" title="Pause harness" onClick={() => map.applyHarnessAction('pause')}>
                Pause
              </button>
              <button id="btn-orbital-dispatch" className={`${styles.actionBtn} ${styles.isPrimary}`} type="button" title="Dispatch workflow" onClick={() => map.applyHarnessAction('dispatch')}>
                Dispatch
              </button>
            </div>
          </footer>
        </div>
      </div>
    </aside>
  );
}
