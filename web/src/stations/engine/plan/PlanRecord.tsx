/** What the whole plan rests on, for windows wide enough to keep it beside the graph. */
import { KeyValue, Meta, Row, SectionTitle, StateChip } from '../../../components/kit/kit';
import type { PlanDataset } from '../../../data/enginePlan';
import { FindingBlock, NoSource } from './StepPanel';
import styles from './EnginePlanView.module.css';

export function PlanRecord({ plan, onPick }: { plan: PlanDataset; onPick: (id: string) => void }) {
  const checks = plan.tasks.flatMap((task) => (task.checks ?? []).map((check) => ({ ...check, task: task.id })));
  return (
    <div className={styles.record}>
      <SectionTitle>Questions</SectionTitle>
      {plan.questions.length ? null : <Meta>No question asked</Meta>}
      <div>
        {plan.questions.map((question) => (
          <Row
            key={question.id}
            title={question.question}
            meta={`${question.id} · step ${question.linkedTaskId}`}
            trailing={
              <StateChip tone={question.status === 'open' ? 'idle' : 'ok'}>
                {question.status === 'open' ? 'Open' : 'Answered'}
              </StateChip>
            }
            onClick={() => onPick(question.linkedTaskId)}
          />
        ))}
      </div>
      <SectionTitle>Findings and sources</SectionTitle>
      {plan.findings.length ? null : <NoSource />}
      {plan.findings.map((finding) => (
        <FindingBlock
          key={finding.id}
          finding={finding}
          sources={plan.sources.filter((source) => finding.sourceIds.includes(source.id))}
        />
      ))}
      <SectionTitle>Verification checks</SectionTitle>
      {checks.length ? null : <Meta>No check defined</Meta>}
      <ul className={styles.checks}>
        {checks.map((check) => (
          <li key={check.id}>
            <strong>{`${check.id} · ${check.text}`}</strong>
            <Meta>{`${check.task} · ${check.result ?? 'No result recorded'}`}</Meta>
          </li>
        ))}
      </ul>
      <SectionTitle>Dispatch</SectionTitle>
      <KeyValue
        rows={[
          ['State', 'Not dispatched'],
          ['Next step', plan.dispatch.scopeTaskIds.join(' · ') || 'No step yet'],
          ['Role', plan.dispatch.assignedRole],
          ['Harness', plan.dispatch.harness],
        ]}
      />
    </div>
  );
}
