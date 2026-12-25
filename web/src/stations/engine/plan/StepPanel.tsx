/** One plan step in full: what holds it, what it is for, what it rests on. */
import type { ReactNode } from 'react';
import { decimals, Spark } from '../../../components/deck';
import { KeyValue, Meta, SectionTitle, StateChip } from '../../../components/kit/kit';
import type { PlanDataset, PlanFinding, PlanQuestion, PlanSource, PlanTask } from '../../../data/enginePlan';
import { statusOf } from '../shared/FlowGraph';
import { hoursText, missingOf, quantile, waitsForOwner } from './planForecast';
import styles from './EnginePlanView.module.css';

export function NoSource() {
  return <Meta>No source yet</Meta>;
}

/** The state the plan gives the step. Amber only when the owner is all it waits for. */
export function StatusChip({ task, plan }: { task: PlanTask; plan: PlanDataset }) {
  const { label, tone } = statusOf(task.status);
  const early = task.status === 'ready' && !waitsForOwner(task, plan.tasks);
  return <StateChip tone={early ? 'idle' : tone === 'run' ? 'ok' : tone}>{label}</StateChip>;
}

/** A link that leads out of the plan: broken but safe, so amber, and not the mark for "needs you". */
export function NotInPlan({ children }: { children: ReactNode }) {
  return (
    <span className={styles.notInPlan}>
      <span aria-hidden="true">△</span>
      <span>{children}</span>
    </span>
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

export function FindingBlock({ finding, sources }: { finding: PlanFinding; sources: readonly PlanSource[] }) {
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

/** With the plan record beside the graph, this panel names a finding instead of repeating it. */
function Evidence({ plan, task, wide }: { plan: PlanDataset; task: PlanTask; wide: boolean }) {
  const findings = plan.findings.filter((finding) => finding.linkedTaskId === task.id);
  const questions = plan.questions.filter((item) => item.linkedTaskId === task.id && item.status === 'open');
  if (!findings.length && !questions.length) return <NoSource />;
  return (
    <>
      {questions.map((question) => (
        <div key={question.id} className={styles.line}>
          <strong>{`${question.id} · ${question.question}`}</strong>
          <StateChip>Open question</StateChip>
        </div>
      ))}
      {findings.map((finding) =>
        wide ? (
          <Meta key={finding.id}>{`${finding.id} · ${finding.title} · in Plan record`}</Meta>
        ) : (
          <FindingBlock
            key={finding.id}
            finding={finding}
            sources={plan.sources.filter((source) => finding.sourceIds.includes(source.id))}
          />
        ),
      )}
    </>
  );
}

function Researcher({ plan, task, wide }: { plan: PlanDataset; task: PlanTask; wide: boolean }) {
  const ids = task.questionIds ?? [];
  if (wide) return ids.length ? <Meta>{`Answers ${ids.join(' · ')} · in Plan record`}</Meta> : <NoSource />;
  const questions: PlanQuestion[] = plan.questions.filter((question) => ids.includes(question.id));
  const findings = plan.findings.filter((finding) => questions.some((item) => item.findingId === finding.id));
  const sources = plan.sources.filter((source) => findings.some((item) => item.sourceIds.includes(source.id)));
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
            <Meta>{`Adds a pass condition to ${finding.linkedTaskId}: ${finding.criterionAdded}`}</Meta>
            <Meta>{`Limit: ${finding.limitation}`}</Meta>
          </div>
        ))
      ) : (
        <NoSource />
      )}
      <SectionTitle>Sources</SectionTitle>
      {sources.length ? sources.map((source) => <SourceQuote key={source.id} source={source} />) : <NoSource />}
    </>
  );
}

function RoleDetail({ plan, task, wide }: { plan: PlanDataset; task: PlanTask; wide: boolean }) {
  if (task.role === 'Architect')
    return task.decisions?.length ? (
      <ul className={styles.bullets} aria-label="Decisions">
        {task.decisions.map((decision) => (
          <li key={decision}>{decision}</li>
        ))}
      </ul>
    ) : (
      <NoSource />
    );
  if (task.role === 'Researcher') return <Researcher plan={plan} task={task} wide={wide} />;
  if (task.role === 'Engineer')
    return (
      <KeyValue
        rows={[
          ['Harness', task.harness ?? 'No source yet'],
          ['Budget', task.budget ?? 'No source yet'],
        ]}
      />
    );
  return task.checks?.length ? (
    <ul className={styles.checks} aria-label="Checks">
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

function StepNames({ steps }: { steps: readonly { id: string; title?: string }[] }) {
  return (
    <ul className={styles.names}>
      {steps.map(({ id, title }) => (
        <li key={id}>{`${id} · ${title ?? 'not in this plan'}`}</li>
      ))}
    </ul>
  );
}

export function StepPanel({
  plan,
  task,
  runs,
  wide,
}: {
  plan: PlanDataset;
  task: PlanTask;
  /** Hours that earlier steps of this kind took. */
  runs: readonly number[] | undefined;
  wide: boolean;
}) {
  const met = task.acceptance.filter((criterion) => criterion.met).length;
  const missing = missingOf(task, plan.tasks);
  const open = task.dependsOn.filter((id) => plan.tasks.some((item) => item.id === id && item.status !== 'complete'));
  const before = task.dependsOn.map((id) => ({ id, title: plan.tasks.find((item) => item.id === id)?.title }));
  const unlocks = plan.tasks.filter((item) => item.dependsOn.includes(task.id));
  const next = plan.dispatch.scopeTaskIds.includes(task.id) && waitsForOwner(task, plan.tasks) ? plan.dispatch : null;
  const sorted = runs ? [...runs].sort((a, b) => a - b) : [];
  return (
    <div className={styles.inspect} data-role={task.role} data-testid="plan-inspector">
      <div className={styles.badges}>
        <StatusChip task={task} plan={plan} />
        <Meta>{task.role}</Meta>
        <Meta>{task.acceptance.length ? `${met} of ${task.acceptance.length} proven` : 'No pass conditions'}</Meta>
      </div>
      <p>{task.scope}</p>

      {task.status === 'complete' ? null : (
        <>
          <SectionTitle>What it waits for</SectionTitle>
          {missing.length ? (
            <NotInPlan>
              {`${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not in this plan. Add ${missing.length > 1 ? 'them' : 'it'} or take the link out.`}
            </NotInPlan>
          ) : null}
          {open.length ? (
            <p>{`${open.join(' and ')} ${open.length > 1 ? 'have' : 'has'} to end first.`}</p>
          ) : next ? (
            <p>{`Your approval. ${next.nextStep}`}</p>
          ) : missing.length ? null : (
            <p>Nothing before it is open.</p>
          )}
          {sorted.length ? (
            <Spark
              label="Past runs of this kind of step"
              values={runs!}
              unit="h"
              format={decimals(1)}
              usual={[quantile(sorted, 0.1), quantile(sorted, 0.9)]}
              over={`${sorted.length} runs · half within ${hoursText(quantile(sorted, 0.5))}`}
              height={28}
            />
          ) : (
            <Meta>Past runs: not known. No earlier step of this kind is recorded.</Meta>
          )}
        </>
      )}

      <SectionTitle>Evidence</SectionTitle>
      <Evidence plan={plan} task={task} wide={wide} />
      <SectionTitle>{task.role}</SectionTitle>
      <RoleDetail plan={plan} task={task} wide={wide} />
      <SectionTitle>Links</SectionTitle>
      <KeyValue
        rows={[
          ['After', before.length ? <StepNames steps={before} /> : 'No step before it'],
          ['Unlocks', unlocks.length ? <StepNames steps={unlocks} /> : 'The finish'],
          ['Last edit', `Revision ${task.latestEdit.revision}, ${task.latestEdit.role}. ${task.latestEdit.note}`],
        ]}
      />
    </div>
  );
}
