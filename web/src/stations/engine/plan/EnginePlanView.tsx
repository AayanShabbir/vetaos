import { useMemo, useState } from 'react';
import { Segmented } from '../../../components/Segmented';
import {
  PLAN_ROLES,
  planFixture,
  type PlanQuestion,
  type PlanRole,
  type PlanTask,
  type PlanTaskStatus,
} from '../../../data/enginePlan';
import styles from './EnginePlanView.module.css';

type PlanViewId = 'plan' | 'research' | 'review';

const VIEW_TABS: ReadonlyArray<{ id: PlanViewId; label: string }> = [
  { id: 'plan', label: 'Plan' },
  { id: 'research', label: 'Research' },
  { id: 'review', label: 'Review dispatch' },
];

const ROLE_OPTIONS = PLAN_ROLES.map((role) => ({
  value: role,
  label: role,
  testId: `plan-role-${role.toLowerCase()}`,
}));

const PLAN_ROLE_COPY: Record<PlanRole, string> = {
  Architect: 'Sets scope, dependencies and acceptance criteria.',
  Researcher: 'Records findings and links evidence to affected tasks.',
  Engineer: 'Implements approved tasks and records the changes.',
  Verifier: 'Defines checks and records evidence against criteria.',
};

const STATUS_WORD: Record<PlanTaskStatus, string> = {
  complete: 'Complete',
  ready: 'Ready',
  waiting: 'Waiting',
};

const STATUS_CLASS: Record<PlanTaskStatus, string | undefined> = {
  complete: styles.statusComplete,
  ready: styles.statusReady,
  waiting: styles.statusWaiting,
};

function StatusMark({ status }: { status: PlanTaskStatus }) {
  return (
    <span className={[styles.status, STATUS_CLASS[status]].filter(Boolean).join(' ')}>
      <i className={styles.statusShape} aria-hidden="true" />
      {STATUS_WORD[status]}
    </span>
  );
}

function DependencyChain({
  tasks,
  activeRole,
  selectedId,
  onSelect,
}: {
  tasks: PlanTask[];
  activeRole: PlanRole;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <ol className={styles.chain} aria-label="Dependency graph, left to right">
      {tasks.map((task, index) => {
        const inRole = task.role === activeRole;
        const selected = task.id === selectedId;
        return (
          <li key={task.id} className={styles.chainItem}>
            {index > 0 ? <span className={styles.edge} aria-hidden="true" /> : null}
            <button
              type="button"
              className={[
                styles.node,
                inRole ? styles.nodeInRole : styles.nodeMuted,
                selected ? styles.nodeSelected : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-pressed={selected}
              data-testid={`plan-node-${task.id}`}
              onClick={() => inRole && onSelect(task.id)}
              tabIndex={inRole ? 0 : -1}
            >
              <span className={styles.nodeId}>{task.id}</span>
              <span className={styles.nodeRole}>{task.role}</span>
              <span className={styles.nodeTitle}>{task.title}</span>
              <StatusMark status={task.status} />
              <span className={styles.nodeBar} aria-hidden="true">
                <i
                  style={{
                    width: `${Math.round(
                      (task.acceptance.filter((c) => c.met).length /
                        Math.max(1, task.acceptance.length)) *
                        100,
                    )}%`,
                  }}
                />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function PlanPane({
  tasks,
  role,
  selected,
  onSelect,
}: {
  tasks: PlanTask[];
  role: PlanRole;
  selected: PlanTask | null;
  onSelect: (id: string) => void;
}) {
  const visible = tasks.filter((task) => task.role === role);
  return (
    <div className={styles.grid}>
      <section className={styles.panel} aria-label="Task list">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Task list</h2>
          <p className={styles.panelMeta}>
            {tasks.length} tasks · {visible.length} for {role}
          </p>
        </header>
        <ul className={styles.taskList}>
          {tasks.map((task) => {
            const inRole = task.role === role;
            return (
              <li key={task.id}>
                <button
                  type="button"
                  className={[
                    styles.taskRow,
                    inRole ? '' : styles.taskRowDim,
                    task.id === selected?.id ? styles.taskRowActive : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-pressed={task.id === selected?.id}
                  data-testid={`plan-task-${task.id}`}
                  onClick={() => onSelect(task.id)}
                >
                  <span className={styles.taskEyebrow}>
                    {task.id} · {task.role}
                  </span>
                  <span className={styles.taskTitle}>{task.title}</span>
                  <StatusMark status={task.status} />
                </button>
              </li>
            );
          })}
        </ul>
        <p className={styles.panelFoot}>Roles edit the plan. Only you approve dispatch.</p>
      </section>

      <section className={`${styles.panel} ${styles.graphPanel}`} aria-label="Dependency graph">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Dependency graph</h2>
          <p className={styles.panelMeta}>Prerequisite → unlocked task</p>
        </header>
        <DependencyChain
          tasks={tasks}
          activeRole={role}
          selectedId={selected?.id ?? null}
          onSelect={onSelect}
        />
        <dl className={styles.roles} aria-label="Role responsibilities" data-testid="plan-roles">
          {PLAN_ROLES.map((r) => (
            <div key={r} className={r === role ? styles.roleActive : undefined}>
              <dt>{r}</dt>
              <dd>{PLAN_ROLE_COPY[r]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={styles.panel} aria-label="Task inspector">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Task inspector</h2>
          <p className={styles.panelMeta}>{selected ? `${selected.id} · ${selected.role}` : role}</p>
        </header>
        {selected ? (
          <div className={styles.inspector}>
            <h3 className={styles.inspectorTitle}>{selected.title}</h3>
            <StatusMark status={selected.status} />
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Scope</span>
              <p className={styles.fieldValue}>{selected.scope}</p>
            </div>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Acceptance criteria</span>
              <ul className={styles.criteria}>
                {selected.acceptance.map((criterion) => (
                  <li key={criterion.id} className={criterion.met ? styles.met : undefined}>
                    {criterion.text}
                  </li>
                ))}
              </ul>
            </div>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Depends on</span>
              <p className={styles.fieldValue}>
                {selected.dependsOn.length ? selected.dependsOn.join(' · ') : 'No prerequisite'}
              </p>
            </div>
            <p className={styles.editNote}>
              {selected.latestEdit.role} · revision {selected.latestEdit.revision}.{' '}
              {selected.latestEdit.note}
            </p>
          </div>
        ) : (
          <p className={styles.empty}>No task selected.</p>
        )}
      </section>
    </div>
  );
}

function ResearchPane({ questions, role }: { questions: PlanQuestion[]; role: PlanRole }) {
  const plan = planFixture.getPlan();
  const visible = questions.filter(
    (q) => plan.tasks.find((t) => t.id === q.linkedTaskId)?.role === role,
  );
  const [questionId, setQuestionId] = useState(visible[0]?.id ?? questions[0]?.id ?? '');
  const question =
    visible.find((q) => q.id === questionId) ?? visible[0] ?? questions[0] ?? null;
  const finding = question?.findingId
    ? plan.findings.find((f) => f.id === question.findingId) ?? null
    : null;
  const sources = finding ? plan.sources.filter((s) => finding.sourceIds.includes(s.id)) : [];

  return (
    <div className={styles.grid}>
      <section className={styles.panel} aria-label="Research questions">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Research questions</h2>
          <p className={styles.panelMeta}>
            {visible.length} questions · {visible.filter((q) => q.status === 'open').length} open
          </p>
        </header>
        <ul className={styles.taskList}>
          {visible.map((q) => (
            <li key={q.id}>
              <button
                type="button"
                className={[styles.taskRow, q.id === question?.id ? styles.taskRowActive : '']
                  .filter(Boolean)
                  .join(' ')}
                aria-pressed={q.id === question?.id}
                data-testid={`plan-question-${q.id}`}
                onClick={() => setQuestionId(q.id)}
              >
                <span className={styles.taskEyebrow}>
                  {q.id} · {q.status === 'open' ? 'Open' : 'Finding ready'}
                </span>
                <span className={styles.taskTitle}>{q.question}</span>
                <span className={styles.taskLinked}>Linked to {q.linkedTaskId}</span>
              </button>
            </li>
          ))}
          {visible.length === 0 ? (
            <li className={styles.empty}>No research linked to {role}.</li>
          ) : null}
        </ul>
      </section>

      <section className={styles.panel} aria-label="Research notes">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Research notes</h2>
          <p className={styles.panelMeta}>{question ? question.question : 'Nothing selected'}</p>
        </header>
        {finding ? (
          <div className={styles.inspector}>
            <span className={styles.fieldLabel}>Finding · {finding.id}</span>
            <h3 className={styles.inspectorTitle}>{finding.title}</h3>
            <p className={styles.fieldValue}>{finding.body}</p>
            <span className={styles.fieldLabel}>Evidence</span>
            {sources.map((source) => (
              <blockquote key={source.id} className={styles.source}>
                <span className={styles.taskEyebrow}>
                  {source.id} · {source.kind}
                </span>
                <strong>{source.title}</strong>
                <p>{source.quote}</p>
              </blockquote>
            ))}
            <p className={styles.editNote}>{finding.limitation}</p>
          </div>
        ) : (
          <p className={styles.empty}>This question has no finding yet.</p>
        )}
      </section>

      <section className={styles.panel} aria-label="Plan impact">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Plan impact</h2>
          <p className={styles.panelMeta}>Finding → acceptance criteria</p>
        </header>
        {finding ? (
          <div className={styles.inspector}>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Linked task</span>
              <p className={styles.fieldValue}>{finding.linkedTaskId}</p>
            </div>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Criterion added</span>
              <p className={styles.fieldValue}>{finding.criterionAdded}</p>
            </div>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Sources</span>
              <p className={styles.fieldValue}>{finding.sourceIds.join(' · ')}</p>
            </div>
            <p className={styles.editNote}>Research does not send work to the fleet.</p>
          </div>
        ) : (
          <p className={styles.empty}>No plan change yet.</p>
        )}
      </section>
    </div>
  );
}

function ReviewPane({ tasks, role }: { tasks: PlanTask[]; role: PlanRole }) {
  const plan = planFixture.getPlan();
  const roleTasks = tasks.filter((t) => t.role === role);
  const target = roleTasks.find((t) => t.status === 'ready') ?? roleTasks[0] ?? null;
  const canApprove = target?.status === 'ready';

  return (
    <div className={styles.grid}>
      <section className={styles.panel} aria-label="Dispatch scope">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Dispatch scope</h2>
          <p className={styles.panelMeta}>Only the selected task will run</p>
        </header>
        <ul className={styles.taskList}>
          {tasks.map((task) => {
            const included = task.id === target?.id;
            return (
              <li key={task.id}>
                <div
                  className={[styles.taskRow, included ? styles.taskRowActive : styles.taskRowDim]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <span className={styles.taskEyebrow}>
                    {included ? 'Included' : 'Not included'} · {task.id}
                  </span>
                  <span className={styles.taskTitle}>{task.title}</span>
                  <span className={styles.taskLinked}>
                    {task.status === 'waiting'
                      ? `Waits for ${task.dependsOn[0] ?? '—'}`
                      : STATUS_WORD[task.status]}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        <p className={styles.panelFoot}>
          If the plan changes, review the new revision before dispatching.
        </p>
      </section>

      <section className={`${styles.panel} ${styles.graphPanel}`} aria-label="Review dispatch">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Review dispatch</h2>
          <p className={styles.panelMeta}>Exactly what will be sent to the fleet</p>
        </header>
        {target ? (
          <div className={styles.inspector}>
            <span className={styles.taskEyebrow}>
              {target.id} · {target.role} · revision {plan.project.revision}
            </span>
            <h3 className={styles.inspectorTitle}>{target.title}</h3>
            <p className={styles.fieldValue}>{target.scope}</p>
            <span className={styles.fieldLabel}>Acceptance criteria</span>
            <ol className={styles.criteria}>
              {target.acceptance.map((criterion, i) => (
                <li key={criterion.id}>
                  {String(i + 1).padStart(2, '0')} {criterion.text}
                </li>
              ))}
            </ol>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Prerequisite</span>
              <p className={styles.fieldValue}>
                {target.dependsOn.length
                  ? `${target.dependsOn.join(' · ')} · complete`
                  : 'None · this task can run alone'}
              </p>
            </div>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Evidence</span>
              <p className={styles.fieldValue}>
                Finding F-01 links the project brief to the manifest criterion.
              </p>
            </div>
          </div>
        ) : (
          <p className={styles.empty}>Nothing to dispatch for {role}.</p>
        )}
      </section>

      <section className={styles.panel} aria-label="Approval">
        <header className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Approval</h2>
          <p className={styles.panelMeta}>Human approval required</p>
        </header>
        <dl className={styles.approvalList}>
          <div className={styles.approvalRow}>
            <dt>Assigned role</dt>
            <dd>{role}</dd>
          </div>
          <div className={styles.approvalRow}>
            <dt>Harness</dt>
            <dd>{plan.dispatch.harness}</dd>
          </div>
          <div className={styles.approvalRow}>
            <dt>Plan revision</dt>
            <dd>{plan.project.revision}</dd>
          </div>
        </dl>
        <p className={styles.editNote}>{plan.dispatch.nextStep}</p>
        <div className={styles.approvalAction}>
          <span className={styles.notDispatched}>Not yet dispatched</span>
          <button
            type="button"
            className={styles.primary}
            data-testid="plan-approve-dispatch"
            disabled={!canApprove}
          >
            Approve dispatch
          </button>
        </div>
      </section>
    </div>
  );
}

export function EnginePlanView() {
  const plan = planFixture.getPlan();
  const [view, setView] = useState<PlanViewId>('plan');
  const [role, setRole] = useState<PlanRole>('Architect');
  const [selectedId, setSelectedId] = useState<string | null>(
    plan.tasks.find((t) => t.role === 'Architect')?.id ?? plan.tasks[0]?.id ?? null,
  );

  const selected = useMemo(
    () => plan.tasks.find((t) => t.id === selectedId) ?? null,
    [plan.tasks, selectedId],
  );

  const handleSelect = (id: string) => {
    const task = plan.tasks.find((t) => t.id === id);
    setSelectedId(id);
    if (task) setRole(task.role);
  };

  const handleRole = (next: PlanRole) => {
    setRole(next);
    const first = plan.tasks.find((t) => t.role === next);
    setSelectedId(first?.id ?? null);
  };

  return (
    <div className={styles.shell} data-testid="panel-plan">
      <header className={styles.masthead}>
        <div>
          <p className={styles.crumbs}>Engine / Projects / {plan.project.id}</p>
          <h1 className={styles.title}>{plan.project.name}</h1>
          <p className={styles.subtitle}>{plan.project.subtitle}</p>
        </div>
        <div className={styles.mastMeta}>
          <span className={styles.sample} title="Sample plan data">
            Sample
          </span>
          <span className={styles.revision}>Revision {plan.project.revision}</span>
          {view === 'plan' ? (
            <button
              type="button"
              className={styles.headerAction}
              data-testid="plan-open-review"
              onClick={() => setView('review')}
            >
              Review dispatch
            </button>
          ) : null}
        </div>
      </header>

      <div className={styles.toolbar}>
        <nav className={styles.viewTabs} aria-label="Plan views">
          {VIEW_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={[styles.viewTab, tab.id === view ? styles.viewTabActive : '']
                .filter(Boolean)
                .join(' ')}
              aria-current={tab.id === view ? 'page' : undefined}
              data-testid={`plan-view-${tab.id}`}
              onClick={() => setView(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <Segmented
          options={ROLE_OPTIONS}
          value={role}
          onChange={handleRole}
          ariaLabel="View as role"
          variant="hud"
          className={styles.roleSwitch}
          testId="plan-role-switch"
        />
      </div>

      {view === 'plan' ? (
        <PlanPane
          tasks={plan.tasks}
          role={role}
          selected={selected}
          onSelect={handleSelect}
        />
      ) : null}
      {view === 'research' ? <ResearchPane questions={plan.questions} role={role} /> : null}
      {view === 'review' ? <ReviewPane tasks={plan.tasks} role={role} /> : null}

    </div>
  );
}
