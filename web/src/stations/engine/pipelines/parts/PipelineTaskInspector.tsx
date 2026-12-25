import { useRef } from 'react';
import type { NamedAction } from '../../../../actions/namedActions';
import { decimals, Ladder, type Source } from '../../../../components/deck';
import {
  Btn,
  GateLadder,
  KeyValue,
  SectionTitle,
  type GateStep,
} from '../../../../components/kit/kit';
import { useEngine } from '../../../../data/engineStore';
import { HARNESS_SPECS, canonicalHarnessName } from '../../../../data/harnesses';
import {
  formatPriorityLabel,
  formatTimestamp,
  gateBadgeInfo,
  type SavantTask,
} from '../../../../data/savant';
import { HoldButton } from '../../approval/HoldButton';
import { HARNESS_SAMPLE } from '../../overview/overviewSample';
import { PHASE } from '../run/phases';
import { clockText, eventsUntil, phaseAt, spentAt, type Phase, type Run } from '../run/runModel';
import { DetailPanel } from './DetailPanel';
import { fmtDuration, parseElapsed } from './runTimelineModel';
import { RunLog } from './RunLog';
import { StateMark, StateWord } from './StateMark';
import { APPROVE_ID, isOver, nextHarness, REASSIGN_ID, useTaskActs } from './useTaskActs';
import styles from './PipelineTaskInspector.module.css';

const APPROVE = { id: APPROVE_ID };
const GATE_LABELS = ['Planned', 'Built', 'Verifying', 'Signoff'] as const;

/** The four gates come from the state at the moment that is shown, and from the gate, only. */
function gateSteps(phase: Phase, gateState: string | undefined, past: boolean): GateStep[] {
  const verified = String(gateState ?? '').toUpperCase() === 'VERIFIED';
  const states: Record<Phase, GateStep['state'][]> = {
    waiting: ['now', 'next', 'next', 'next'],
    queued: ['done', 'next', 'next', 'next'],
    running: ['done', 'now', 'next', 'next'],
    approval: ['done', 'done', 'now', 'next'],
    ready: ['done', 'done', 'now', 'next'],
    // The record keeps no time for the gate checks, so in the past only the last state is sure.
    done: verified && !past ? ['done', 'done', 'done', 'done'] : ['done', 'done', 'now', 'next'],
    blocked: ['done', 'next', 'next', 'next'],
    failed: ['done', 'fail', 'next', 'next'],
    unknown: ['next', 'next', 'next', 'next'],
  };
  return GATE_LABELS.map((label, index) => ({ label, state: states[phase][index]! }));
}

const cleanName = (raw: string | undefined, fallback: string) =>
  canonicalHarnessName(
    String(raw || fallback)
      .replace(/\s*\(Design Sample\)/i, '')
      .trim(),
  );

export interface PipelineTaskInspectorProps {
  open: boolean;
  docked?: boolean;
  source: Source;
  run: Run;
  task: SavantTask | null;
  /** The moment that is shown, or null at the latest one. */
  at: number | null;
  /** Why nothing can be approved now. Null when it can. */
  locked: string | null;
  autopsy: NamedAction;
  nameOf: (taskId: string) => string;
  onClose: () => void;
  onSelectDepTask: (taskId: string) => void;
}

export function PipelineTaskInspector({
  open,
  docked = false,
  source,
  run,
  task,
  at,
  locked,
  autopsy,
  nameOf,
  onClose,
  onSelectDepTask,
}: PipelineTaskInspectorProps) {
  const { mode, activeWorkspace, layout } = useEngine();
  const past = at !== null;
  const tid = task ? String(task.task_id) : '';
  const phase = task ? phaseAt(run, tid, at) : 'unknown';
  const depth = tid ? layout.depthMap.get(tid) : undefined;
  // The record keeps no times for the gate. Only the log says when it began to wait for the owner.
  const gate = !past
    ? gateBadgeInfo(task?.gateState)
    : phase === 'approval'
      ? gateBadgeInfo('AWAITING APPROVAL')
      : null;
  const harness = task ? cleanName(task.harness, 'AGY') : '';
  const spec = HARNESS_SPECS.find((item) => item.name === harness);
  const harnessId = spec?.id ?? (harness.toLowerCase() || 'antigravity');

  const to = task ? nextHarness(task) : '';
  const toModel = HARNESS_SPECS.find((item) => item.name === to)?.model;

  const spent = task ? spentAt(run, tid, at) : null;
  const budget = parseElapsed(task?.budget ?? '');
  const lines = task ? eventsUntil(run, at).shown.filter((event) => event.taskId === tid) : [];
  const own = task ? run.events.filter((event) => event.taskId === tid).length : 0;

  const shown = docked || (open && Boolean(task));
  const buttons = useRef<HTMLDivElement>(null);
  const { actions, askedFor, reassigning, holdKey, approveHeld, track } = useTaskActs({
    run,
    task,
    locked,
    visible: shown,
    nameOf,
    onShow: onSelectDepTask,
    box: buttons,
  });

  const deps = task?.depends_on ?? [];
  const next = task
    ? run.tasks.filter((other) => (other.depends_on ?? []).map(String).includes(tid))
    : [];
  const link = (other: SavantTask) => {
    const id = String(other.task_id);
    const now = phaseAt(run, id, at);
    return (
      <>
        <StateMark phase={now} />
        <span className={styles.linkName}>{other.title}</span>
        <span
          className={styles.linkState}
        >{`${cleanName(other.harness, 'Engine')} · ${PHASE[now].word}`}</span>
      </>
    );
  };

  return (
    <DetailPanel
      id="pipeline-task-inspector"
      open={shown}
      docked={docked}
      // A docked inspector is a column; Escape and Close must not collapse it.
      onClose={docked ? ignore : onClose}
      data-harness={harnessId}
      title="Task detail"
      source={source}
    >
      <div
        id="pipeline-inspector-empty"
        className={styles.empty}
        hidden={Boolean(task && activeWorkspace)}
      >
        <p>
          {mode === 'demo'
            ? 'Pick a task in the graph to look inside it.'
            : 'Nothing to look into while the live read is off.'}
        </p>
      </div>

      {task && activeWorkspace ? (
        <div id="pipeline-inspector-content" className={styles.content}>
          <section className={styles.part} aria-label="Task summary">
            <h3 id="pipeline-task-title" className={styles.title}>
              {task.title || tid}
            </h3>
            <div className={styles.states}>
              <span id="pipeline-task-status">
                <StateWord phase={phase} />
              </span>
              <span
                id="pipeline-task-gate"
                className={styles.gate}
                data-waits={phase === 'approval' || undefined}
              >
                {gate ? `Gate ${gate.glyph} ${gate.label}` : 'Gate not known then'}
              </span>
            </div>
            <div className={styles.states}>
              <span id="pipeline-task-priority">{`Priority: ${formatPriorityLabel(task.priority)}`}</span>
              <span id="pipeline-task-depth">
                {typeof depth === 'number' ? `Depth ${depth}` : 'Unlinked'}
              </span>
            </div>
            <div ref={buttons} className={styles.actions} {...track}>
              {phase === 'failed' ? (
                <Btn
                  variant="chosen"
                  action={autopsy}
                  arg={tid}
                  data-testid="pipelines-open-autopsy"
                >
                  Open autopsy
                </Btn>
              ) : null}
              <HoldButton
                key={holdKey}
                {...APPROVE}
                disabled={locked !== null}
                action={actions.approve}
                arg={tid}
                onHeld={approveHeld}
              >
                Approve / Unblock
              </HoldButton>
              <Btn
                id={REASSIGN_ID}
                title="Show which harness would get this task"
                disabled={locked !== null || isOver(task)}
                aria-expanded={reassigning}
                action={actions.reassign}
                arg={tid}
              >
                Reassign
              </Btn>
            </div>
            <p className={styles.note} role={askedFor === tid ? 'status' : undefined}>
              {locked ??
                actions.approve.blocked(tid) ??
                (askedFor === tid
                  ? 'Keep Approve pressed until the bar is full.'
                  : 'Keep Approve pressed for 0.8 s.')}
              {locked === null && isOver(task) ? ' It is over, so it keeps its harness.' : ''}
            </p>
            {reassigning ? (
              <div
                className={styles.review}
                role="group"
                aria-label="Confirm the new harness"
                data-testid="pipelines-reassign"
              >
                <KeyValue
                  rows={[
                    ['Has it now', `${harness} · ${spec?.model ?? 'model not known'}`],
                    ['Gets it', `${to} · ${toModel ?? 'model not known'}`],
                  ]}
                />
                <div className={styles.confirm}>
                  <Btn
                    variant="chosen"
                    action={actions.confirmReassign}
                    arg={tid}
                    data-testid="pipelines-reassign-confirm"
                  >
                    {`Give it to ${to}`}
                  </Btn>
                  <Btn action={actions.cancelReassign}>Cancel</Btn>
                </div>
              </div>
            ) : null}
          </section>

          <section className={styles.part} aria-label="Time and budget">
            <Ladder
              label={past ? `Work until ${clockText(at)}` : 'Work so far'}
              unit="min"
              format={decimals(1)}
              rows={[
                {
                  id: 'spent',
                  label: 'Spent',
                  value: spent === null ? null : spent / 60,
                  target: budget ? budget / 60 : null,
                  signal:
                    spent !== null && budget && spent > budget
                      ? { tone: 'wait', word: 'Over budget' }
                      : {
                          tone: PHASE[phase].tone === 'fail' ? 'fail' : 'ok',
                          word: PHASE[phase].word,
                        },
                },
              ]}
            />
            <p id="pipeline-task-timestamps" className={styles.note}>
              {`${spent !== null ? `Elapsed ${fmtDuration(spent)}` : phase === 'unknown' || phase === 'done' ? 'Elapsed time not known' : 'Not started'} · Budget ${task.budget || 'not set'}`}
              <span className={styles.moment}>{`Updated ${formatTimestamp(task.updated_at)}`}</span>
            </p>
          </section>

          <section className={styles.part} aria-label="Task gates">
            <SectionTitle>Gates</SectionTitle>
            <GateLadder label="Gate ladder" steps={gateSteps(phase, task.gateState, past)} />
          </section>

          <section className={styles.part} aria-label="Task log">
            <SectionTitle>Task log</SectionTitle>
            <pre id="pipeline-run-log" className={styles.log}>
              {lines.length
                ? lines
                    .map((event) =>
                      [event.clock, event.tag && `[${event.tag}]`, event.text]
                        .filter(Boolean)
                        .join(' '),
                    )
                    .join('\n')
                : own
                  ? 'Nothing was written yet.'
                  : 'This task has no log.'}
            </pre>
            {own > lines.length ? (
              <p
                className={styles.note}
              >{`${own - lines.length} later not shown: this is the past`}</p>
            ) : null}
          </section>

          <section className={styles.part} aria-label="Task dependencies">
            <SectionTitle>Depends on</SectionTitle>
            <div id="pipeline-task-deps" className={styles.links}>
              {deps.length === 0 ? (
                <p className={styles.note}>Nothing. It could start at once.</p>
              ) : null}
              {deps.map((id) => {
                const other = run.rows.get(String(id))?.task;
                return (
                  <button
                    key={id}
                    type="button"
                    className={styles.link}
                    disabled={!other}
                    onClick={() => onSelectDepTask(String(id))}
                  >
                    {other ? (
                      link(other)
                    ) : (
                      <span className={styles.linkName}>{`${id}: not in this workspace`}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className={styles.part} aria-label="Unlocks next">
            <SectionTitle>Unlocks next</SectionTitle>
            <div id="pipeline-task-dependents" className={styles.links}>
              {next.length === 0 ? (
                <p className={styles.note}>Nothing. It is the end of this chain.</p>
              ) : null}
              {next.map((other) => (
                <button
                  key={other.task_id}
                  type="button"
                  className={styles.link}
                  onClick={() => onSelectDepTask(String(other.task_id))}
                >
                  {link(other)}
                </button>
              ))}
            </div>
          </section>

          <section className={styles.part} aria-label="Task record">
            <SectionTitle>Who, where and record</SectionTitle>
            <KeyValue
              rows={[
                ['Harness', <span id="pipeline-task-harness-note">{harness}</span>],
                ['Model', <span id="pipeline-task-model">{spec?.model ?? 'Not known'}</span>],
                [
                  'Machine',
                  <span id="pipeline-task-machine">
                    {HARNESS_SAMPLE[harnessId]?.machine ?? 'Not known'}
                  </span>,
                ],
                ['Verifier', task.verifier ? canonicalHarnessName(task.verifier) : 'Not set'],
                [
                  'Works in',
                  <span id="pipeline-task-isolation">{task.workspaceMode || 'inherit'}</span>,
                ],
                [
                  'Workspace',
                  <span id="pipeline-task-workspace">
                    {activeWorkspace.name || activeWorkspace.workspace_id}
                  </span>,
                ],
                ['Task ID', <span id="pipeline-task-id">{tid}</span>],
                [
                  'Workspace ID',
                  <span id="pipeline-task-workspace-id">
                    {task.workspace_id || activeWorkspace.workspace_id}
                  </span>,
                ],
                ['Sequence', task.seq ? `#${task.seq}` : 'Not known'],
                ['Created', formatTimestamp(task.created_at)],
              ]}
            />
          </section>

          {docked ? (
            <section className={`${styles.part} ${styles.whole}`} aria-label="Whole run">
              <SectionTitle>Log of the whole run</SectionTitle>
              <RunLog run={run} at={at} selectedId={tid} nameOf={nameOf} />
            </section>
          ) : null}
        </div>
      ) : null}
    </DetailPanel>
  );
}

function ignore() {}
