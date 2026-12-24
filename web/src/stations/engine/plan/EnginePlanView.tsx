import { useCallback, useState } from 'react';
import {
  Btn,
  DataTable,
  Empty,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  SectionTitle,
  Segments,
  StateChip,
  TaskCard,
  type Tone,
} from '../../../components/kit/kit';
import {
  PLAN_ROLES,
  planFixture,
  type PlanDataset,
  type PlanQuestion,
  type PlanRole,
  type PlanTask,
  type PlanTaskStatus,
} from '../../../data/enginePlan';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { columnsOf, Details, TabBody, TaskFlow } from './tabParts';
import styles from './EnginePlanView.module.css';

type PlanViewId = 'plan' | 'research' | 'review';

const VIEW_TABS = (
  [
    ['plan', 'Plan'],
    ['research', 'Research'],
    ['review', 'Review dispatch'],
  ] as const
).map(([value, label]) => ({ value, label, testId: `plan-view-${value}` }));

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

const STATUS: Record<PlanTaskStatus, { word: string; tone: Tone }> = {
  complete: { word: 'Complete', tone: 'ok' },
  ready: { word: 'Ready', tone: 'wait' },
  waiting: { word: 'Waiting', tone: 'idle' },
};

const questionWord = (q: PlanQuestion) => (q.status === 'open' ? 'Open' : 'Finding ready');

function StatusChip({ status }: { status: PlanTaskStatus }) {
  return <StateChip tone={STATUS[status].tone}>{STATUS[status].word}</StateChip>;
}

function MetChip({ met }: { met: boolean }) {
  return <StateChip tone={met ? 'ok' : 'idle'}>{met ? 'Met' : 'Not met'}</StateChip>;
}

function DependencyGraph({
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
  // shortcut: one column per task, which fits a single chain; use pipelineLayout once plans branch.
  const edgeInto = (task: PlanTask | undefined, previous: PlanTask | undefined) =>
    task && previous && task.dependsOn.includes(previous.id)
      ? task.status === 'ready'
        ? ('lit' as const)
        : ('dim' as const)
      : undefined;

  return (
    <div className={styles.canvas}>
      <dl
        className={styles.roles}
        style={columnsOf(tasks.length)}
        aria-label="Role responsibilities"
        data-testid="plan-roles"
      >
        {tasks.map((task) => (
          <div key={task.id} className={task.role === activeRole ? styles.roleOn : undefined}>
            <dt>{task.role}</dt>
            <dd>{PLAN_ROLE_COPY[task.role]}</dd>
          </div>
        ))}
      </dl>
      <TaskFlow
        label="Dependency graph, left to right"
        columns={tasks.map((task, index) => {
          const inRole = task.role === activeRole;
          const met = task.acceptance.filter((c) => c.met).length;
          return {
            key: task.id,
            cards: [
              {
                key: task.id,
                into: edgeInto(task, tasks[index - 1]),
                out: edgeInto(tasks[index + 1], task),
                card: (
                  <TaskCard
                    who={`${task.id} · ${task.role}`}
                    title={task.title}
                    state={STATUS[task.status].word}
                    tone={STATUS[task.status].tone}
                    trailing={`${met}/${task.acceptance.length} met`}
                    selected={task.id === selectedId}
                    className={inRole ? undefined : styles.dim}
                    aria-pressed={task.id === selectedId}
                    data-testid={`plan-node-${task.id}`}
                    onClick={() => inRole && onSelect(task.id)}
                    tabIndex={inRole ? 0 : -1}
                  />
                ),
              },
            ],
          };
        })}
      />
    </div>
  );
}

function PlanLower({ tasks }: { tasks: PlanTask[] }) {
  const plan = planFixture.getPlan();
  const conditions = tasks.flatMap((task) => task.acceptance.map((c) => ({ ...c, task: task.id })));
  const open = plan.questions.filter((q) => q.status === 'open');
  return (
    <>
      <Panel title="Pass conditions" className={styles.tall}>
        <DataTable
          label="Pass conditions"
          columns={[
            { key: 'text', label: 'Condition', render: (c) => <span className={styles.wrap}>{c.text}</span> },
            { key: 'task', label: 'Task', width: '48px', render: (c) => c.task },
            { key: 'met', label: 'State', width: '80px', render: (c) => <MetChip met={c.met} /> },
          ]}
          rows={conditions}
          rowKey={(c) => c.id}
        />
      </Panel>
      <Panel title="Evidence">
        {plan.findings.map((finding) => (
          <Finding key={finding.id} plan={plan} findingId={finding.id} />
        ))}
        {open.map((q) => (
          <Meta key={q.id}>
            {q.id} · Open · {q.question} · Linked to {q.linkedTaskId}
          </Meta>
        ))}
      </Panel>
      <Panel title="Plan edits">
        <DataTable
          label="Plan edits"
          columns={[
            { key: 'task', label: 'Task', width: '48px', render: (t) => t.id },
            { key: 'rev', label: 'Rev', width: '40px', render: (t) => t.latestEdit.revision },
            { key: 'note', label: 'Latest edit', render: (t) => <span className={styles.wrap}>{t.latestEdit.note}</span> },
          ]}
          rows={tasks}
          rowKey={(t) => t.id}
        />
      </Panel>
    </>
  );
}

function Finding({ plan, findingId }: { plan: PlanDataset; findingId: string }) {
  const finding = plan.findings.find((f) => f.id === findingId);
  if (!finding) return null;
  return (
    <>
      <Meta>Finding · {finding.id}</Meta>
      <SectionTitle>{finding.title}</SectionTitle>
      <p>{finding.body}</p>
      {plan.sources
        .filter((s) => finding.sourceIds.includes(s.id))
        .map((source) => (
          <blockquote key={source.id} className={styles.source}>
            <Meta>
              {source.id} · {source.kind}
            </Meta>
            <strong>{source.title}</strong>
            <p>{source.quote}</p>
          </blockquote>
        ))}
      <Meta>{finding.limitation}</Meta>
    </>
  );
}

function ResearchLower({ question }: { question: PlanQuestion | null }) {
  const plan = planFixture.getPlan();
  const finding = plan.findings.find((f) => f.id === question?.findingId) ?? null;
  return (
    <>
      <Panel
        title="Research notes"
        meta={question ? question.question : 'Nothing selected'}
        className={styles.tall}
      >
        {finding ? (
          <Finding plan={plan} findingId={finding.id} />
        ) : (
          <Empty title="No finding">
            <p>This question has no finding yet.</p>
          </Empty>
        )}
      </Panel>
      <Panel title="Plan impact" meta="Finding → acceptance criteria" className={styles.tall}>
        {finding ? (
          <>
            <KeyValue
              rows={[
                ['Linked task', finding.linkedTaskId],
                ['Criterion added', finding.criterionAdded],
                ['Sources', finding.sourceIds.join(' · ')],
              ]}
            />
            <Meta>Research does not send work to the fleet.</Meta>
          </>
        ) : (
          <Empty title="No plan change">
            <p>No plan change yet.</p>
          </Empty>
        )}
      </Panel>
    </>
  );
}

function ReviewLower({ tasks, role, target }: { tasks: PlanTask[]; role: PlanRole; target: PlanTask | null }) {
  const plan = planFixture.getPlan();
  const canApprove = target?.status === 'ready';
  const findings = plan.findings.filter((f) => f.linkedTaskId === target?.id);
  return (
    <>
      <Panel title="Review dispatch" meta="Exactly what will be sent to the fleet" className={styles.tall}>
        {target ? (
          <>
            <Meta>
              {target.id} · {target.role} · revision {plan.project.revision}
            </Meta>
            <SectionTitle>{target.title}</SectionTitle>
            <p>{target.scope}</p>
            <SectionTitle>Acceptance criteria</SectionTitle>
            <ol className={styles.list}>
              {target.acceptance.map((criterion) => (
                <li key={criterion.id}>{criterion.text}</li>
              ))}
            </ol>
            <KeyValue
              rows={[
                [
                  'Prerequisite',
                  target.dependsOn.length
                    ? target.dependsOn
                        .map((id) => {
                          const dep = tasks.find((t) => t.id === id);
                          return dep ? `${id} · ${STATUS[dep.status].word.toLowerCase()}` : id;
                        })
                        .join(', ')
                    : 'None · this task can run alone',
                ],
                [
                  'Evidence',
                  findings.length
                    ? findings.map((f) => `Finding ${f.id} · ${f.title}`).join(', ')
                    : 'No finding is linked to this task',
                ],
              ]}
            />
            <Meta>If the plan changes, review the new revision before dispatching.</Meta>
          </>
        ) : (
          <Empty title="Nothing to dispatch">
            <p>Nothing to dispatch for {role}.</p>
          </Empty>
        )}
      </Panel>
      <Panel title="Approval" meta="Human approval required" className={styles.tall}>
        <KeyValue
          rows={[
            ['Assigned role', role],
            ['Harness', plan.dispatch.harness],
            ['Plan revision', plan.project.revision],
          ]}
        />
        <p>{plan.dispatch.nextStep}</p>
        <div className={styles.approve}>
          <StateChip tone="wait">Not yet dispatched</StateChip>
          <Btn variant="chosen" data-testid="plan-approve-dispatch" disabled={!canApprove}>
            Approve dispatch
          </Btn>
        </div>
        {canApprove ? null : <Meta>Only a ready task can be approved.</Meta>}
      </Panel>
    </>
  );
}

export function EnginePlanView() {
  const plan = planFixture.getPlan();
  const [view, setView] = useState<PlanViewId>('plan');
  const [role, setRole] = useState<PlanRole>('Architect');
  const [selectedId, setSelectedId] = useState<string | null>(
    plan.tasks.find((t) => t.role === 'Architect')?.id ?? plan.tasks[0]?.id ?? null,
  );
  const [questionId, setQuestionId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const closeDetails = useCallback(() => setDetailsOpen(false), []);

  const selected = plan.tasks.find((t) => t.id === selectedId) ?? null;
  const roleTasks = plan.tasks.filter((t) => t.role === role);
  const target = roleTasks.find((t) => t.status === 'ready') ?? roleTasks[0] ?? null;
  const questions = plan.questions.filter(
    (q) => plan.tasks.find((t) => t.id === q.linkedTaskId)?.role === role,
  );
  const question =
    questions.find((q) => q.id === questionId) ?? questions[0] ?? plan.questions[0] ?? null;

  const handleSelect = (id: string) => {
    const task = plan.tasks.find((t) => t.id === id);
    setSelectedId(id);
    setDetailsOpen(true);
    if (task) setRole(task.role);
  };

  const handleRole = (next: PlanRole) => {
    setRole(next);
    setSelectedId(plan.tasks.find((t) => t.role === next)?.id ?? null);
  };

  const list =
    view === 'research'
      ? {
          title: 'Research questions',
          meta: `${questions.length} questions · ${questions.filter((q) => q.status === 'open').length} open`,
        }
      : view === 'review'
        ? { title: 'Dispatch scope', meta: 'Only the selected task will run' }
        : { title: 'Task list', meta: `${plan.tasks.length} tasks · ${roleTasks.length} for ${role}` };

  const unlocks = plan.tasks.filter((t) => selected && t.dependsOn.includes(selected.id));

  return (
    <>
      <EnginePageHeading
        title="Plan"
        facts={`${plan.project.name} · revision ${plan.project.revision} · ${plan.tasks.length} tasks · Example data`}
        sources={[
          {
            id: 'plan',
            name: 'Plan',
            tone: 'idle',
            state: 'Fixed sample',
            detail: 'A sample plan in this build. Nothing is read from a live source.',
          },
        ]}
        actions={
          view === 'plan' ? (
            <Btn variant="chosen" data-testid="plan-open-review" onClick={() => setView('review')}>
              Review dispatch
            </Btn>
          ) : null
        }
      />
      <TabBody data-testid="panel-plan">
        <Panel aria-label={list.title} title={list.title} meta={list.meta}>
          <RowList>
            {view === 'research'
              ? questions.map((q) => (
                  <li key={q.id}>
                    <Row
                      title={q.question}
                      meta={`${q.id} · ${questionWord(q)} · for ${q.linkedTaskId}`}
                      selected={q.id === question?.id}
                      aria-pressed={q.id === question?.id}
                      data-testid={`plan-question-${q.id}`}
                      onClick={() => setQuestionId(q.id)}
                    />
                  </li>
                ))
              : view === 'review'
                ? plan.tasks.map((task) => {
                    const included = task.id === target?.id;
                    return (
                      <li key={task.id}>
                        <Row
                          title={task.title}
                          meta={`${included ? 'Included' : 'Not included'} · ${task.id} · ${
                            task.status === 'waiting'
                              ? `Waits for ${task.dependsOn[0] ?? '—'}`
                              : STATUS[task.status].word
                          }`}
                          selected={included}
                          aria-pressed={included}
                          className={included ? undefined : styles.dim}
                          onClick={() => handleSelect(task.id)}
                        />
                      </li>
                    );
                  })
                : plan.tasks.map((task) => (
                    <li key={task.id}>
                      <Row
                        title={task.title}
                        meta={`${task.id} · ${task.role}`}
                        trailing={<StatusChip status={task.status} />}
                        selected={task.id === selected?.id}
                        aria-pressed={task.id === selected?.id}
                        className={task.role === role ? undefined : styles.dim}
                        data-testid={`plan-task-${task.id}`}
                        onClick={() => handleSelect(task.id)}
                      />
                    </li>
                  ))}
          </RowList>
          {view === 'research' && questions.length === 0 ? (
            <Empty title="No research">
              <p>No research linked to {role}.</p>
            </Empty>
          ) : null}
          <div className={styles.project}>
            <SectionTitle>Project</SectionTitle>
            <p>{plan.project.subtitle}</p>
            <KeyValue
              rows={[
                ['Id', plan.project.id],
                ['Revision', plan.project.revision],
              ]}
            />
            <Meta>Roles edit the plan. Only you approve dispatch.</Meta>
          </div>
        </Panel>

        <div className={styles.work}>
          <Panel aria-label="Dependency graph" className={styles.graph}>
            <div className={styles.toolbar}>
              <Segments kind="tab" ariaLabel="Plan views" options={VIEW_TABS} value={view} onSelect={setView} />
              <div data-testid="plan-role-switch">
                <Segments ariaLabel="View as role" options={ROLE_OPTIONS} value={role} onSelect={handleRole} />
              </div>
              <Meta className={styles.key}>Prerequisite → unlocked task</Meta>
            </div>
            <DependencyGraph tasks={plan.tasks} activeRole={role} selectedId={selected?.id ?? null} onSelect={handleSelect} />
          </Panel>
          <div className={styles.lower} data-view={view}>
            {view === 'plan' ? <PlanLower tasks={plan.tasks} /> : null}
            {view === 'research' ? <ResearchLower question={question} /> : null}
            {view === 'review' ? <ReviewLower tasks={plan.tasks} role={role} target={target} /> : null}
          </div>
        </div>

        <Details
          open={detailsOpen}
          onClose={closeDetails}
          aria-label="Task inspector"
          title={selected ? selected.title : 'Task details'}
          meta={selected ? `${selected.id} · ${selected.role}` : role}
        >
          {selected ? (
            <>
              <div>
                <StatusChip status={selected.status} />
              </div>
              <SectionTitle>Scope</SectionTitle>
              <p>{selected.scope}</p>
              <SectionTitle>Acceptance criteria</SectionTitle>
              <ul className={styles.criteria}>
                {selected.acceptance.map((criterion) => (
                  <li key={criterion.id}>
                    <MetChip met={criterion.met} />
                    <span>{criterion.text}</span>
                  </li>
                ))}
              </ul>
              <SectionTitle>Dependencies</SectionTitle>
              <KeyValue
                rows={[
                  ['Depends on', selected.dependsOn.join(' · ') || 'No prerequisite'],
                  ['Unlocks', unlocks.map((t) => t.id).join(' · ') || 'Nothing'],
                ]}
              />
              <SectionTitle>Latest edit</SectionTitle>
              <Meta>
                {selected.latestEdit.role} · revision {selected.latestEdit.revision}. {selected.latestEdit.note}
              </Meta>
            </>
          ) : (
            <Empty title="No task selected" />
          )}
        </Details>
      </TabBody>
    </>
  );
}
