import { useState } from 'react';
import {
  Empty,
  KeyValue,
  Meta,
  Panel,
  Row,
  SectionTitle,
  StateChip,
  type Tone,
} from '../../../components/kit/kit';
import {
  PLAN_ROLES,
  planFixture,
  type PlanDataset,
  type PlanFinding,
  type PlanQuestion,
  type PlanRole,
  type PlanSource,
  type PlanTask,
  type PlanTaskStatus,
} from '../../../data/enginePlan';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useWide } from '../shared/useWide';
import { LaneGraph } from '../shared/FlowGraph';
import styles from './EnginePlanView.module.css';

const STATUS: Record<PlanTaskStatus, { word: string; tone: Tone }> = {
  complete: { word: 'Complete', tone: 'ok' },
  ready: { word: 'Ready', tone: 'wait' },
  waiting: { word: 'Waiting', tone: 'idle' },
};

function NoSource() {
  return <Meta>No source yet</Meta>;
}

function StatusChip({ status }: { status: PlanTaskStatus }) {
  return <StateChip tone={STATUS[status].tone}>{STATUS[status].word}</StateChip>;
}

function TaskGroups({
  plan,
  role,
  selectedId,
  onRole,
  onPick,
}: {
  plan: PlanDataset;
  role: PlanRole;
  selectedId: string | null;
  onRole: (role: PlanRole) => void;
  onPick: (id: string) => void;
}) {
  return (
    <div className={styles.roleList} role="group" aria-label="Tasks by role">
      {PLAN_ROLES.map((groupRole) => {
        const tasks = plan.tasks.filter((task) => task.role === groupRole);
        const active = groupRole === role;
        return (
          <section
            key={groupRole}
            className={`${styles.roleGroup} ${styles.roleColour}`}
            data-role={groupRole}
            data-active={active}
          >
            <button
              type="button"
              className={styles.roleHead}
              aria-pressed={active}
              data-testid={`plan-role-${groupRole.toLowerCase()}`}
              onClick={() => onRole(groupRole)}
            >
              <span className={styles.roleDot} aria-hidden="true" />
              <span className={styles.roleName}>{groupRole}</span>
              <Meta className={styles.roleCount}>{`${tasks.length} ${
                tasks.length === 1 ? 'task' : 'tasks'
              }`}</Meta>
            </button>
            <p className={styles.roleCopy}>{plan.roles[groupRole]}</p>
            <ul className={styles.taskList}>
              {tasks.map((task) => (
                <li key={task.id} className={styles.taskItem}>
                  <Row
                    className={styles.taskRow}
                    title={task.title}
                    meta={`${task.id}${
                      task.dependsOn.length ? ` · after ${task.dependsOn.join(', ')}` : ''
                    }`}
                    trailing={<StatusChip status={task.status} />}
                    selected={task.id === selectedId}
                    aria-pressed={task.id === selectedId}
                    data-testid={`plan-task-${task.id}`}
                    onClick={() => onPick(task.id)}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function SourceQuote({ source }: { source: PlanSource }) {
  return (
    <blockquote className={styles.source}>
      <Meta>{`${source.id} · ${source.kind}`}</Meta>
      <strong>{source.title}</strong>
      <p>{source.quote}</p>
    </blockquote>
  );
}

function FindingBlock({
  finding,
  sources,
}: {
  finding: PlanFinding;
  sources: readonly PlanSource[];
}) {
  return (
    <div className={styles.finding}>
      <strong>{`${finding.id} · ${finding.title}`}</strong>
      <p>{finding.body}</p>
      <Meta>{`Limit: ${finding.limitation}`}</Meta>
      {sources.map((source) => (
        <SourceQuote key={source.id} source={source} />
      ))}
    </div>
  );
}

/** With the plan record beside the graph, the detail panel names a finding instead of repeating it. */
function FindingRef({ finding }: { finding: PlanFinding }) {
  return <Meta>{`${finding.id} · ${finding.title} · in Plan record`}</Meta>;
}

function Evidence({ plan, task, wide }: { plan: PlanDataset; task: PlanTask; wide: boolean }) {
  const findings = plan.findings.filter((finding) => finding.linkedTaskId === task.id);
  const openQuestions = plan.questions.filter(
    (question) => question.linkedTaskId === task.id && question.status === 'open',
  );
  if (!findings.length && !openQuestions.length) return <NoSource />;
  return (
    <>
      {findings.map((finding) =>
        wide ? (
          <FindingRef key={finding.id} finding={finding} />
        ) : (
          <FindingBlock
            key={finding.id}
            finding={finding}
            sources={plan.sources.filter((source) => finding.sourceIds.includes(source.id))}
          />
        ),
      )}
      {openQuestions.map((question) => (
        <Meta key={question.id}>{`${question.id} · Open question · ${question.question}`}</Meta>
      ))}
    </>
  );
}

function RoleDetail({ plan, task, wide }: { plan: PlanDataset; task: PlanTask; wide: boolean }) {
  if (task.role === 'Architect') {
    return (
      <>
        <SectionTitle>Scope</SectionTitle>
        <p>{task.scope}</p>
        <SectionTitle>Decisions</SectionTitle>
        {task.decisions?.length ? (
          <ul className={styles.bullets}>
            {task.decisions.map((decision) => (
              <li key={decision}>{decision}</li>
            ))}
          </ul>
        ) : (
          <NoSource />
        )}
      </>
    );
  }

  if (task.role === 'Researcher' && wide) {
    const ids = task.questionIds ?? [];
    return (
      <>
        <SectionTitle>Answers</SectionTitle>
        {ids.length ? <Meta>{`${ids.join(' · ')} · in Plan record`}</Meta> : <NoSource />}
      </>
    );
  }

  if (task.role === 'Researcher') {
    const questions: PlanQuestion[] = plan.questions.filter((question) =>
      task.questionIds?.includes(question.id),
    );
    const findings = plan.findings.filter((finding) =>
      questions.some((question) => question.findingId === finding.id),
    );
    const sources = plan.sources.filter((source) =>
      findings.some((finding) => finding.sourceIds.includes(source.id)),
    );
    return (
      <>
        <SectionTitle>Questions</SectionTitle>
        {questions.length ? (
          questions.map((question) => (
            <div key={question.id} className={styles.line}>
              <strong>{`${question.id} · ${question.question}`}</strong>
              <Meta>{question.status === 'open' ? 'Open' : 'Finding ready'}</Meta>
            </div>
          ))
        ) : (
          <NoSource />
        )}
        <SectionTitle>Findings</SectionTitle>
        {findings.length ? (
          findings.map((finding) => (
            <div key={finding.id} className={styles.finding}>
              <strong>{`${finding.id} · ${finding.title}`}</strong>
              <p>{finding.body}</p>
              <Meta>{`Adds criterion to ${finding.linkedTaskId}: ${finding.criterionAdded}`}</Meta>
              <Meta>{`Limit: ${finding.limitation}`}</Meta>
            </div>
          ))
        ) : (
          <NoSource />
        )}
        <SectionTitle>Sources</SectionTitle>
        {sources.length ? (
          sources.map((source) => <SourceQuote key={source.id} source={source} />)
        ) : (
          <NoSource />
        )}
      </>
    );
  }

  if (task.role === 'Engineer') {
    return (
      <KeyValue
        rows={[
          ['Harness', task.harness ?? 'No source yet'],
          ['Budget', task.budget ?? 'No source yet'],
        ]}
      />
    );
  }

  return task.checks?.length ? (
    <ul className={styles.checks}>
      {task.checks.map((check) => (
        <li key={check.id}>
          <strong>{`${check.id} · ${check.text}`}</strong>
          <Meta>{check.result ?? 'No source yet'}</Meta>
        </li>
      ))}
    </ul>
  ) : (
    <NoSource />
  );
}

/** Everything the plan rests on, for windows wide enough to keep it beside the graph. */
function PlanEvidence({ plan, onPick }: { plan: PlanDataset; onPick: (id: string) => void }) {
  return (
    <div className={styles.evidence}>
      <SectionTitle>Questions</SectionTitle>
      {plan.questions.map((question) => (
        <Row
          key={question.id}
          title={question.question}
          meta={`${question.id} · task ${question.linkedTaskId}`}
          trailing={
            <StateChip tone={question.status === 'open' ? 'wait' : 'ok'}>
              {question.status === 'open' ? 'Open' : 'Answered'}
            </StateChip>
          }
          onClick={() => onPick(question.linkedTaskId)}
        />
      ))}
      <SectionTitle>Findings and sources</SectionTitle>
      {plan.findings.map((finding) => (
        <FindingBlock
          key={finding.id}
          finding={finding}
          sources={plan.sources.filter((source) => finding.sourceIds.includes(source.id))}
        />
      ))}
      <SectionTitle>Verification checks</SectionTitle>
      <ul className={styles.checks}>
        {plan.tasks.flatMap((task) =>
          (task.checks ?? []).map((check) => (
            <li key={check.id}>
              <strong>{`${check.id} · ${check.text}`}</strong>
              <Meta>{`${task.id} · ${check.result ?? 'Not run yet'}`}</Meta>
            </li>
          )),
        )}
      </ul>
      <SectionTitle>Dispatch</SectionTitle>
      <KeyValue
        rows={[
          ['State', 'Not dispatched'],
          ['Next task', plan.dispatch.scopeTaskIds.join(' · ')],
          ['Role', plan.dispatch.assignedRole],
          ['Harness', plan.dispatch.harness],
        ]}
      />
      <p>{plan.dispatch.nextStep}</p>
    </div>
  );
}

function Inspector({ plan, task, wide }: { plan: PlanDataset; task: PlanTask; wide: boolean }) {
  const met = task.acceptance.filter((criterion) => criterion.met).length;
  const unlocks = plan.tasks.filter((item) => item.dependsOn.includes(task.id));
  return (
    <div
      className={`${styles.inspect} ${styles.roleColour}`}
      data-role={task.role}
      data-testid="plan-inspector"
    >
      <div className={styles.badges}>
        <StatusChip status={task.status} />
        <StateChip tone={task.acceptance.length && met === task.acceptance.length ? 'ok' : 'idle'}>
          {`${met}/${task.acceptance.length} pass conditions met`}
        </StateChip>
        <span className={`${styles.roleTag} ${styles.roleColour}`} data-role={task.role}>
          {task.role}
        </span>
      </div>
      {task.role === 'Architect' ? null : (
        <>
          <SectionTitle>Scope</SectionTitle>
          <p>{task.scope}</p>
        </>
      )}
      <SectionTitle>Pass conditions</SectionTitle>
      {task.acceptance.length ? (
        <ul className={styles.criteria} aria-label="Pass conditions">
          {task.acceptance.map((criterion) => (
            <li key={criterion.id} data-met={criterion.met}>
              <StateChip tone={criterion.met ? 'ok' : 'idle'}>
                {criterion.met ? 'Met' : 'Open'}
              </StateChip>
              <span>{criterion.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <NoSource />
      )}
      <SectionTitle>Evidence</SectionTitle>
      <Evidence plan={plan} task={task} wide={wide} />
      <SectionTitle>Plan edits</SectionTitle>
      {task.latestEdit ? (
        <Meta>
          {`${task.latestEdit.role} · revision ${task.latestEdit.revision} · ${task.latestEdit.note}`}
        </Meta>
      ) : (
        <NoSource />
      )}
      <SectionTitle>{task.role}</SectionTitle>
      <RoleDetail plan={plan} task={task} wide={wide} />
      <SectionTitle>Dependencies</SectionTitle>
      <KeyValue
        rows={[
          ['Depends on', task.dependsOn.length ? task.dependsOn.join(' · ') : 'No prerequisite'],
          [
            'Unlocks',
            unlocks.length
              ? unlocks.map((item) => `${item.id} · ${item.title}`).join(' · ')
              : 'Nothing',
          ],
        ]}
      />
    </div>
  );
}

export function EnginePlanView() {
  const plan = planFixture.getPlan();
  const [role, setRole] = useState<PlanRole>('Architect');
  const [selectedId, setSelectedId] = useState<string | null>(
    plan.tasks.find((task) => task.status === 'ready')?.id ?? plan.tasks[0]?.id ?? null,
  );
  const selected = plan.tasks.find((task) => task.id === selectedId) ?? null;
  const wide = useWide();

  const pickTask = (id: string) => {
    const task = plan.tasks.find((item) => item.id === id);
    setSelectedId(id);
    if (task) setRole(task.role);
  };

  const pickRole = (next: PlanRole) => {
    setRole(next);
    const own = plan.tasks.filter((task) => task.role === next);
    const first = own.find((task) => task.status !== 'complete') ?? own[0];
    if (first) setSelectedId(first.id);
  };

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
      />
      <div className={styles.body} data-testid="panel-plan">
        {wide ? null : (
          <Panel
            aria-label="Tasks by role"
            title="Tasks by role"
            meta={`${plan.tasks.length} tasks · ${PLAN_ROLES.length} roles`}
            className={styles.left}
          >
            <TaskGroups
              plan={plan}
              role={role}
              selectedId={selected?.id ?? null}
              onRole={pickRole}
              onPick={pickTask}
            />
          </Panel>
        )}
        <Panel
          aria-label="Plan flow"
          title="Plan flow"
          meta="One lane per role · left to right by prerequisite · bars = pass conditions met"
          className={styles.graphPanel}
        >
          <LaneGraph
            tasks={plan.tasks.map((task) => ({ ...task, note: task.scope }))}
            selectedId={selected?.id ?? null}
            onPick={pickTask}
            lanes={wide ? plan.roles : undefined}
            onLane={(next) => pickRole(next as PlanRole)}
          />
        </Panel>
        <Panel
          aria-label="Task inspector"
          title={selected ? selected.title : 'Task inspector'}
          meta={selected ? `${selected.id} · ${selected.role}` : 'No task picked'}
          className={styles.inspector}
        >
          {selected ? (
            <Inspector plan={plan} task={selected} wide={wide} />
          ) : (
            <Empty title="No task selected">
              <p>Pick a task on the left.</p>
            </Empty>
          )}
        </Panel>
        {wide ? (
          <Panel
            aria-label="Plan record"
            title="Plan record"
            meta={`${plan.questions.length} questions · ${plan.findings.length} findings · ${plan.sources.length} sources`}
            className={styles.sources}
          >
            <PlanEvidence plan={plan} onPick={pickTask} />
          </Panel>
        ) : null}
      </div>
    </>
  );
}
