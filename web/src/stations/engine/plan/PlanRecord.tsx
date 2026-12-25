/** What the whole plan rests on, for windows wide enough to keep it beside the graph. */
import { KeyValue, Meta, Row, SectionTitle, StateChip } from '../../../components/kit/kit';
import type { PlanDataset } from '../../../data/enginePlan';
import { FindingBlock } from './StepPanel';
import styles from './EnginePlanView.module.css';

export function PlanRecord({ plan, onPick }: { plan: PlanDataset; onPick: (id: string) => void }) {
  return (
    <div className={styles.record}>
      <SectionTitle>Questions</SectionTitle>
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
          ['Next step', plan.dispatch.scopeTaskIds.join(' · ')],
          ['Role', plan.dispatch.assignedRole],
          ['Harness', plan.dispatch.harness],
        ]}
      />
    </div>
  );
}
