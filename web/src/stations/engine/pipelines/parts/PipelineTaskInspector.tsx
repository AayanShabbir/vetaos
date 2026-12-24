import { GateLadder, KeyValue, SlideIn, type GateStep } from '../../../../components/kit/kit';
import { useEngine } from '../../../../data/engineStore';
import { HARNESS_SPECS, canonicalHarnessName } from '../../../../data/harnesses';
import {
  formatPriorityLabel,
  formatStatusLabel,
  formatTimestamp,
  gateBadgeInfo,
  mapTaskStage,
  stageDisplayLabel,
  type SavantTask,
} from '../../../../data/savant';
import { HARNESS_SAMPLE } from '../../overview/overviewSample';
import styles from '../EnginePipelinesView.module.css';

interface PipelineTaskInspectorProps {
  open: boolean;
  onClose: () => void;
  onSelectDepTask: (taskId: string) => void;
}

const STAGE_CLASS_MAP = {
  done: styles.isDone,
  blocked: styles.isBlocked,
  active: styles.isActive,
  todo: styles.isTodo,
} as const;

const GATE_CLASS_MAP = {
  'is-green': styles.isGreen,
  'is-amber': styles.isAmber,
  'is-red': styles.isRed,
  'is-neutral': styles.isNeutral,
} as const;

const GATE_LABELS = ['Planned', 'Built', 'Verifying', 'Signoff'] as const;

/** The four gates come from the real status and gate state only. */
function gateSteps(task: SavantTask | null): GateStep[] {
  const stage = mapTaskStage(task?.status);
  const gate = String(task?.gateState ?? '').toUpperCase();
  let states: GateStep['state'][];
  if (stage === 'blocked' || gate === 'BLOCKED') {
    states = ['done', 'done', 'fail', 'next'];
  } else if (stage === 'todo') {
    states = ['now', 'next', 'next', 'next'];
  } else if (stage === 'done' && gate === 'VERIFIED') {
    states = ['done', 'done', 'done', 'done'];
  } else if (gate === 'VERIFIED') {
    states = ['done', 'done', 'done', 'now'];
  } else if (stage === 'done' || gate === 'AWAITING APPROVAL') {
    states = ['done', 'done', 'now', 'next'];
  } else {
    states = ['done', 'now', 'next', 'next'];
  }
  return GATE_LABELS.map((label, index) => ({ label, state: states[index]! }));
}

export function PipelineTaskInspector({ open, onClose, onSelectDepTask }: PipelineTaskInspectorProps) {
  const {
    mode,
    activeWorkspace,
    allWorkspaceTasks,
    selectedTask,
    layout,
    approveSelectedTask,
    reassignSelectedTask,
  } = useEngine();

  const task = mode === 'demo' && activeWorkspace ? selectedTask : null;
  const tid = task ? String(task.task_id) : '';
  const stageKey = task ? mapTaskStage(task.status) : 'todo';
  const depth = tid ? layout.depthMap.get(tid) : undefined;
  const gate = gateBadgeInfo(task?.gateState);
  const cleanHarness = task
    ? canonicalHarnessName(
        String(task.harness || 'Antigravity').replace(/\s*\(Design Sample\)/i, '').trim(),
      )
    : '';
  const hSpec =
    HARNESS_SPECS.find((item) => item.name === cleanHarness) ??
    HARNESS_SPECS.find((item) => item.id === cleanHarness.toLowerCase());
  const harnessId = hSpec?.id ?? (cleanHarness.toLowerCase() || 'antigravity');
  const model = hSpec?.model ?? '—';
  const machine = HARNESS_SAMPLE[harnessId]?.machine ?? '—';
  const statusGlyph =
    stageKey === 'done' ? '✓' : stageKey === 'blocked' ? '▲' : stageKey === 'active' ? '●' : '○';

  const allLogLines = allWorkspaceTasks.flatMap((item) =>
    Array.isArray(item.stepLog) ? item.stepLog : [],
  );
  const simLines = (task?.stepLog ?? []).filter((line) => line.includes('[sim:'));
  const baseLines = allLogLines.filter((line) => !simLines.includes(line));
  const logLines = [...baseLines, ...simLines].slice(-6);

  const byId = new Map<string, SavantTask>(
    allWorkspaceTasks.map((t) => [String(t.task_id), t]),
  );
  const deps = task && Array.isArray(task.depends_on) ? task.depends_on : [];
  const downstream = task
    ? allWorkspaceTasks.filter(
        (candidate) =>
          Array.isArray(candidate.depends_on) && candidate.depends_on.map(String).includes(tid),
      )
    : [];

  return (
    <SlideIn
      id="pipeline-task-inspector"
      open={open && Boolean(task)}
      onClose={onClose}
      harness={harnessId}
      aria-label="Task detail"
      title={task?.title || tid || 'Task detail'}
      meta={mode === 'demo' ? 'Task detail · Interactive' : 'Offline preview · Zero network'}
    >
      <div id="pipeline-inspector-body" className={styles.inspectorBody}>
        <div
          id="pipeline-inspector-empty"
          className={`pipeline-list-state ${styles.pipelineListState}`}
          hidden={Boolean(task && activeWorkspace)}
        >
          <p>
            Select a task node on the spatial topology canvas to inspect its metadata and upstream
            dependencies.
          </p>
        </div>

        <div
          id="pipeline-inspector-content"
          className={`v4-inspector-sections ${styles.v4InspectorSections}`}
          hidden={!task || !activeWorkspace}
        >
          <section className={`inspector-well ${styles.inspectorWell}`} aria-label="Task summary">
            <h3
              id="pipeline-task-title"
              className={`pipeline-task-title ${styles.pipelineTaskTitle}`}
            >
              {task?.title || tid}
            </h3>
            <div className={`pipeline-task-badges ${styles.pipelineTaskBadges}`}>
              <span
                id="pipeline-task-status"
                className={`pipeline-status-badge is-${stageKey} ${styles.pipelineStatusBadge} ${STAGE_CLASS_MAP[stageKey]}`}
              >
                {`${statusGlyph} ${formatStatusLabel(task?.status)}`}
              </span>
              <span
                id="pipeline-task-priority"
                className={`pipeline-status-badge ${styles.pipelineStatusBadge}`}
              >
                {`Priority: ${formatPriorityLabel(task?.priority)}`}
              </span>
              <span
                id="pipeline-task-depth"
                className={`pipeline-status-badge ${styles.pipelineStatusBadge}`}
              >
                {typeof depth === 'number' ? `Depth ${depth}` : 'Unlinked'}
              </span>
              <span
                id="pipeline-task-gate"
                className={`status-pill ${gate.cls} ${styles.statusPill} ${GATE_CLASS_MAP[gate.cls]}`}
              >
                {`${gate.glyph} ${gate.label}`}
              </span>
            </div>
          </section>

          <section
            className={`inspector-well ${styles.inspectorWell}`}
            aria-label="Harness, model and machine"
          >
            <h4 className={`inspector-section-label ${styles.inspectorSectionLabel}`}>
              Who and where
            </h4>
            <KeyValue
              rows={[
                ['Harness', <span id="pipeline-task-harness-note">{cleanHarness}</span>],
                ['Model', <span id="pipeline-task-model">{model}</span>],
                ['Machine', <span id="pipeline-task-machine">{machine}</span>],
              ]}
            />
          </section>

          <section className={`inspector-well ${styles.inspectorWell}`} aria-label="Task gates">
            <h4 className={`inspector-section-label ${styles.inspectorSectionLabel}`}>Gates</h4>
            <GateLadder label="Gate ladder" steps={gateSteps(task)} />
          </section>

          <section className={`inspector-well ${styles.inspectorWell}`} aria-label="Task metadata">
            <h4 className={`inspector-section-label ${styles.inspectorSectionLabel}`}>
              Stage &amp; timing breakdown
            </h4>
            <dl
              className={`inspector-dl inspector-dl-grid ${styles.inspectorDl} ${styles.inspectorDlGrid}`}
            >
              <div className={`inspector-dl-row ${styles.inspectorDlRow}`}>
                <dt className={`inspector-dt ${styles.inspectorDt}`}>Task</dt>
                <dd
                  id="pipeline-task-id"
                  className={`inspector-dd ${styles.inspectorDd} ${styles.inspectorDdWrap}`}
                >
                  {task?.title || tid || '—'}
                </dd>
              </div>
              <div className={`inspector-dl-row ${styles.inspectorDlRow}`}>
                <dt className={`inspector-dt ${styles.inspectorDt}`}>Pipeline stage</dt>
                <dd id="pipeline-task-stage" className={`inspector-dd ${styles.inspectorDd}`}>
                  {stageDisplayLabel(stageKey)}
                </dd>
              </div>
              <div className={`inspector-dl-row ${styles.inspectorDlRow}`}>
                <dt className={`inspector-dt ${styles.inspectorDt}`}>Isolation &amp; verifier</dt>
                <dd
                  id="pipeline-task-isolation"
                  className={`inspector-dd ${styles.inspectorDd} ${styles.inspectorDdWrap}`}
                >
                  {`${task?.workspaceMode || 'inherit'} · Verifier: ${canonicalHarnessName(task?.verifier || 'Codex')}`}
                </dd>
              </div>
              <div className={`inspector-dl-row is-wide ${styles.inspectorDlRow} ${styles.isWide}`}>
                <dt className={`inspector-dt ${styles.inspectorDt}`}>Workspace</dt>
                <dd
                  id="pipeline-task-workspace"
                  className={`inspector-dd is-prose ${styles.inspectorDd} ${styles.isProse}`}
                >
                  {activeWorkspace?.name || activeWorkspace?.workspace_id || ''}
                </dd>
              </div>
              <div className={`inspector-dl-row is-wide ${styles.inspectorDlRow} ${styles.isWide}`}>
                <dt className={`inspector-dt ${styles.inspectorDt}`}>Timing breakdown</dt>
                <dd
                  id="pipeline-task-timestamps"
                  className={`inspector-dd ${styles.inspectorDd} ${styles.inspectorDdWrap}`}
                >
                  {`Elapsed ${task?.elapsed || '00m 00s'} · Budget ${task?.budget || '15m'} · Updated ${formatTimestamp(task?.updated_at)}`}
                </dd>
              </div>
            </dl>
          </section>

          <section
            className={`inspector-well ${styles.inspectorWell}`}
            aria-label="Task dependencies"
          >
            <h4 className={`inspector-section-label ${styles.inspectorSectionLabel}`}>Depends on</h4>
            <div id="pipeline-task-deps" className={`pipeline-dep-list ${styles.pipelineDepList}`}>
              {deps.length === 0 ? (
                <p className={`inspector-dd is-prose ${styles.inspectorDd} ${styles.isProse}`}>
                  Ready immediately (no prerequisites)
                </p>
              ) : (
                deps.map((depId) => {
                  const linkedTask = byId.get(String(depId));
                  const owner = linkedTask
                    ? canonicalHarnessName(
                        String(linkedTask.harness || 'Engine')
                          .replace(/\s*\(Design Sample\)/i, '')
                          .trim(),
                      )
                    : '';
                  const lg = linkedTask ? gateBadgeInfo(linkedTask.gateState) : null;
                  return (
                    <button
                      key={depId}
                      type="button"
                      className={`obs-btn obs-btn-ghost pipeline-dep-link ${styles.obsBtn} ${styles.obsBtnGhost} ${styles.pipelineDepLink}`}
                      disabled={!linkedTask}
                      onClick={() => linkedTask && onSelectDepTask(String(linkedTask.task_id))}
                    >
                      <span className={`pipeline-dep-link-title ${styles.pipelineDepLinkTitle}`}>
                        {linkedTask ? linkedTask.title : 'External dependency'}
                      </span>
                      <span className={`pipeline-dep-link-id ${styles.pipelineDepLinkId}`}>
                        {linkedTask && lg ? `${owner} · ${lg.shortLabel}` : 'Details unavailable'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className={`inspector-well ${styles.inspectorWell}`} aria-label="Unlocks next">
            <h4 className={`inspector-section-label ${styles.inspectorSectionLabel}`}>
              Unlocks next
            </h4>
            <div
              id="pipeline-task-dependents"
              className={`pipeline-dep-list ${styles.pipelineDepList}`}
            >
              {downstream.length === 0 ? (
                <p className={`inspector-dd is-prose ${styles.inspectorDd} ${styles.isProse}`}>
                  Final milestone in this chain
                </p>
              ) : (
                downstream.map((child) => {
                  const owner = canonicalHarnessName(
                    String(child.harness || 'Engine')
                      .replace(/\s*\(Design Sample\)/i, '')
                      .trim(),
                  );
                  const lg = gateBadgeInfo(child.gateState);
                  return (
                    <button
                      key={child.task_id}
                      type="button"
                      className={`obs-btn obs-btn-ghost pipeline-dep-link ${styles.obsBtn} ${styles.obsBtnGhost} ${styles.pipelineDepLink}`}
                      onClick={() => onSelectDepTask(String(child.task_id))}
                    >
                      <span className={`pipeline-dep-link-title ${styles.pipelineDepLinkTitle}`}>
                        {child.title}
                      </span>
                      <span className={`pipeline-dep-link-id ${styles.pipelineDepLinkId}`}>
                        {`${owner} · ${lg.shortLabel}`}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className={`inspector-well ${styles.inspectorWell}`} aria-label="Run log">
            <h4 className={`inspector-section-label ${styles.inspectorSectionLabel}`}>
              Workspace log tail
            </h4>
            <pre
              id="pipeline-run-log"
              className={`pipeline-log-preview ${styles.pipelineLogPreview}`}
            >
              {logLines.length ? logLines.join('\n') : 'No sample log entries available.'}
            </pre>
          </section>
        </div>

        <footer
          className={`inspector-well inspector-footer ${styles.inspectorWell} ${styles.inspectorFooter}`}
        >
          <div
            className={`inspector-action-row pipeline-run-actions ${styles.inspectorActionRow} ${styles.pipelineRunActions}`}
            aria-label="Run actions unavailable in sample mode"
          >
            <button
              className={`obs-btn is-primary ${styles.obsBtn} ${styles.isPrimary}`}
              type="button"
              disabled
              title="Read-only sample"
            >
              Retry
            </button>
            <button
              className={`obs-btn ${styles.obsBtn}`}
              type="button"
              disabled
              title="Read-only sample"
            >
              Cancel
            </button>
          </div>
          <div className={`inspector-action-row ${styles.inspectorActionRow}`}>
            <button
              id="btn-pipeline-approve"
              className={`obs-btn obs-btn-pill is-primary ${styles.obsBtn} ${styles.obsBtnPill} ${styles.isPrimary}`}
              type="button"
              title="Approve or unblock selected task"
              onClick={() => {
                approveSelectedTask();
              }}
            >
              <span>Approve / Unblock</span>
            </button>
            <button
              id="btn-pipeline-reassign"
              className={`obs-btn obs-btn-pill ${styles.obsBtn} ${styles.obsBtnPill}`}
              type="button"
              title="Reassign task to next harness"
              onClick={() => {
                reassignSelectedTask();
              }}
            >
              <span>Reassign</span>
            </button>
          </div>
        </footer>
      </div>
    </SlideIn>
  );
}
