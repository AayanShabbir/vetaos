import { useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { BigNumber, decimals, Ladder, Panel, type Source } from '../../../components/deck';
import { useNow } from '../../../components/deck/hooks';
import { Btn, Empty, Meta, Row, StateChip } from '../../../components/kit/kit';
import {
  PLAN_ROLES,
  planFixture,
  type PlanDataset,
  type PlanRole,
  type PlanTask,
} from '../../../data/enginePlan';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { LaneGraph, ProofMarks } from '../shared/FlowGraph';
import { useWide } from '../shared/useWide';
import { ForecastGraph } from './ForecastGraph';
import { blockChain, forecastPlan, hoursText, quantile, type Forecast } from './planForecast';
import { PlanRecord } from './PlanRecord';
import { PAST_RUNS_SAMPLE } from './planRuns';
import { StatusChip, StepPanel } from './StepPanel';
import styles from './EnginePlanView.module.css';

const SAMPLE: Source = { state: 'sample', asOf: null };

const listed = (ids: readonly string[]) =>
  ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}` : (ids[0] ?? '');

/** "13:05", with the day in front when it is not today. */
function clockText(time: number, now: number): string {
  const sameDay = new Date(time).toDateString() === new Date(now).toDateString();
  return new Intl.DateTimeFormat('en-GB', {
    ...(sameDay ? {} : { weekday: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(time);
}

/** The answer: whether it finishes, how long that takes, and who has to move first. */
function Headline({
  forecast,
  steps,
  waiting,
}: {
  forecast: Forecast;
  steps: number;
  waiting: readonly string[];
}) {
  const now = useNow();
  if (forecast.state === 'known') {
    const { early, middle, late } = forecast.finish;
    const at = (hours: number) => clockText(now + hours * 3_600_000, now);
    return (
      <div className={styles.headline} data-testid="plan-finish">
        <BigNumber
          label="Finishes in"
          value={middle}
          format={hoursText}
          signal={
            waiting.length
              ? { tone: 'wait', word: `once you start ${listed(waiting)}` }
              : { tone: 'idle', word: 'from now' }
          }
        />
        <p>{`8 of 10 draws: ${hoursText(early)} to ${hoursText(late)}`}</p>
        <Meta>{`If it starts now: ${at(early)} to ${at(late)}`}</Meta>
      </div>
    );
  }
  if (forecast.state === 'done')
    return (
      <div className={styles.headline} data-testid="plan-finish">
        <BigNumber
          label="Finish"
          value={steps}
          unit={`of ${steps} steps done`}
          signal={{ tone: 'ok', word: 'finished' }}
        />
      </div>
    );
  if (forecast.state === 'stuck')
    return (
      <div className={styles.headline} data-testid="plan-finish">
        <StateChip tone="fail">This plan cannot finish</StateChip>
        <p>{`${listed(forecast.ids)} wait for each other.`}</p>
        <Meta>Take one of the red links out.</Meta>
      </div>
    );
  return (
    <div className={styles.headline} data-testid="plan-finish" data-known="false">
      <BigNumber label="Finishes in" value={null} />
    </div>
  );
}

/** What has to end first, the root cause on top. Follows the pointer; without it, the whole plan. */
function InTheWay({
  plan,
  target,
  selectedId,
  wide,
  show,
}: {
  plan: PlanDataset;
  target: string | null;
  selectedId: string | null;
  wide: boolean;
  show: NamedAction;
}) {
  const chain = blockChain(plan.tasks, target);
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  const first = chain[0]?.ids[0];
  const own = target ? byId.get(target) : undefined;
  return (
    <section className={styles.way} aria-label="What is in the way" data-testid="plan-chain" data-target={target ?? 'finish'}>
      <h3>{own ? `What blocks ${own.id}` : 'In the way of the finish'}</h3>
      {own?.status === 'complete' ? (
        <StateChip tone="ok">Nothing. It is done.</StateChip>
      ) : chain.length ? (
        <ol>
          {chain.map((level) => {
            const ready = level.ids.every((id) => byId.get(id)?.status === 'ready');
            const questions = plan.questions.filter(
              (item) => item.status === 'open' && level.ids.includes(item.linkedTaskId),
            );
            return (
              <li key={level.ids.join(' ')} data-own={level.ids.includes(target ?? '') || undefined}>
                <StateChip tone={level.loop ? 'fail' : ready ? 'wait' : 'idle'}>
                  {level.loop
                    ? `${listed(level.ids)}: a loop`
                    : ready
                      ? `${listed(level.ids)} ${level.ids.length > 1 ? 'wait' : 'waits'} for you`
                      : `${listed(level.ids)} after ${listed(level.waitsFor)}`}
                </StateChip>
                {wide
                  ? level.ids.map((id) => (
                      <Meta key={id} className={styles.wayNote}>
                        {`${id} ${byId.get(id)!.title} · ${byId.get(id)!.acceptance.filter((item) => !item.met).length} to prove`}
                      </Meta>
                    ))
                  : null}
                {questions.map((question) => (
                  <Meta key={question.id} className={styles.wayNote}>
                    {`Question ${question.id} is still open`}
                  </Meta>
                ))}
              </li>
            );
          })}
        </ol>
      ) : (
        <Meta>Nothing is open.</Meta>
      )}
      {first && first !== selectedId ? (
        <Btn className={styles.wayButton} action={show} arg={first}>
          {`Show ${first}`}
        </Btn>
      ) : null}
    </section>
  );
}

/** Every pass condition of the plan. A mark fills when its proof arrives. */
function ProofLedger({
  plan,
  role,
  selectedId,
  wide,
  onRole,
  onPick,
}: {
  plan: PlanDataset;
  role: PlanRole;
  selectedId: string | null;
  wide: boolean;
  onRole: (role: PlanRole) => void;
  onPick: (id: string) => void;
}) {
  return (
    <div className={styles.ledger} role="group" aria-label="Pass conditions by role">
      {PLAN_ROLES.map((groupRole) => {
        const active = groupRole === role;
        return (
          <section key={groupRole} className={styles.roleGroup} aria-label={groupRole}>
            <button
              type="button"
              className={styles.roleHead}
              aria-pressed={active}
              title={plan.roles[groupRole]}
              data-testid={`plan-role-${groupRole.toLowerCase()}`}
              onClick={() => onRole(groupRole)}
            >
              <span>{groupRole}</span>
              {wide ? <Meta>{plan.roles[groupRole]}</Meta> : null}
            </button>
            <ul>
              {plan.tasks
                .filter((task) => task.role === groupRole)
                .map((task) => (
                  <li key={task.id} className={styles.proofRow} data-selected={task.id === selectedId || undefined}>
                    <Row
                      className={styles.taskRow}
                      title={
                        <>
                          <span className={styles.taskId}>{task.id}</span> {task.title}
                        </>
                      }
                      selected={task.id === selectedId}
                      aria-pressed={task.id === selectedId}
                      data-testid={`plan-task-${task.id}`}
                      onClick={() => onPick(task.id)}
                    />
                    <Conditions task={task} plan={plan} wide={wide} />
                    <span className={styles.proofState}>
                      <StatusChip status={task.status} />
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Conditions({ task, plan, wide }: { task: PlanTask; plan: PlanDataset; wide: boolean }) {
  const from = (text: string) =>
    plan.findings.find((finding) => finding.linkedTaskId === task.id && finding.criterionAdded === text);
  return (
    <ul className={styles.criteria} aria-label={`Pass conditions of ${task.id}`}>
      {task.acceptance.map((criterion) => (
        <li key={criterion.id} data-met={criterion.met}>
          <ProofMarks of={[criterion]} />
          <span>
            <span className="sr-only">{criterion.met ? 'Proven: ' : 'Open: '}</span>
            <span>{criterion.text}</span>
          </span>
          {wide && from(criterion.text) ? <Meta>{`from ${from(criterion.text)!.id}`}</Meta> : null}
        </li>
      ))}
    </ul>
  );
}

/** Where the range comes from: how long each kind of step took, and how often it decided the finish. */
function PastRuns({ plan, forecast }: { plan: PlanDataset; forecast: Forecast }) {
  const open = plan.tasks.filter((task) => task.status !== 'complete');
  const steps = forecast.state === 'known' ? forecast.steps : [];
  if (!open.length)
    return (
      <Empty title="No step is open">
        <Meta>Past runs are compared for open steps only.</Meta>
      </Empty>
    );
  return (
    <div className={styles.basis}>
      <Ladder
        label="Hours a step took, middle run"
        rows={open.map((task) => {
          const sorted = [...(PAST_RUNS_SAMPLE[task.id] ?? [])].sort((a, b) => a - b);
          return {
            id: task.id,
            label: task.id,
            value: sorted.length ? quantile(sorted, 0.5) : null,
            usual: sorted.length ? ([quantile(sorted, 0.1), quantile(sorted, 0.9)] as const) : null,
          };
        })}
        unit="h"
        format={decimals(1)}
      />
      <Ladder
        label="Decides the finish, share of draws"
        rows={open.map((task) => {
          const step = steps.find((item) => item.id === task.id);
          return { id: task.id, label: task.id, value: step ? step.critical * 100 : null };
        })}
        max={100}
        unit="%"
      />
      <Meta>
        Usual: 8 in 10 past runs. Each draw takes one past run for every open step, so the finish range is as wide as
        the past was.
      </Meta>
    </div>
  );
}

export function EnginePlanView() {
  const plan = planFixture.getPlan();
  const [role, setRole] = useState<PlanRole>('Architect');
  const [selectedId, setSelectedId] = useState<string | null>(
    plan.tasks.find((task) => task.status === 'ready')?.id ?? plan.tasks[0]?.id ?? null,
  );
  const [pointedId, setPointedId] = useState<string | null>(null);
  const wide = useWide();
  const selected = plan.tasks.find((task) => task.id === selectedId) ?? null;
  const tasks = useMemo(() => plan.tasks.map((task) => ({ ...task, note: task.scope })), [plan]);
  const forecast = useMemo(() => forecastPlan(plan.tasks, PAST_RUNS_SAMPLE), [plan]);
  const waiting = plan.tasks.filter((task) => task.status === 'ready').map((task) => task.id);
  const chain = useMemo(
    () => (pointedId ? new Set(blockChain(plan.tasks, pointedId).flatMap((level) => level.ids)) : null),
    [plan, pointedId],
  );
  const conditions = plan.tasks.flatMap((task) => task.acceptance);

  const pickTask = (id: string) => {
    const task = plan.tasks.find((item) => item.id === id);
    if (!task) return;
    setSelectedId(id);
    setRole(task.role);
  };

  const pickRole = (next: PlanRole) => {
    setRole(next);
    const own = plan.tasks.filter((task) => task.role === next);
    const first = own.find((task) => task.status !== 'complete') ?? own[0];
    if (first) setSelectedId(first.id);
  };

  const show = useMemo<NamedAction>(
    () => ({
      name: 'plan.showStep',
      label: (id) => `Show plan step ${id}`,
      blocked: (id) =>
        !plan.tasks.some((task) => task.id === id)
          ? `${id || 'That step'} is not in this plan`
          : id === selectedId
            ? `${id} is already shown`
            : null,
      run: (id) => {
        setSelectedId(id);
        setRole(plan.tasks.find((task) => task.id === id)!.role);
      },
    }),
    [plan, selectedId, setSelectedId, setRole],
  );
  useEffect(() => registerActions([show]), [show]);

  const headline = <Headline forecast={forecast} steps={plan.tasks.length} waiting={waiting} />;
  const way = <InTheWay plan={plan} target={pointedId} selectedId={selectedId} wide={wide} show={show} />;
  const order = (
    <LaneGraph
      tasks={tasks}
      selectedId={selected?.id ?? null}
      onPick={pickTask}
      lanes={wide ? plan.roles : undefined}
      onLane={(next) => pickRole(next as PlanRole)}
    />
  );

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
          {
            id: 'plan-runs',
            name: 'Past runs',
            tone: 'idle',
            state: 'Fixed sample',
            detail: 'Sample step times. No store records how long a step took, so the finish range is a sample too.',
          },
        ]}
      />
      <div className={styles.body} data-testid="panel-plan">
        <Panel
          hero
          title="Will it finish, and what is in the way"
          source={forecast.state === 'unknown' ? { state: 'unknown', asOf: null, reason: forecast.reason } : SAMPLE}
          className={styles.hero}
        >
          <ForecastGraph
            tasks={tasks}
            forecast={forecast}
            selectedId={selected?.id ?? null}
            chain={chain}
            onPick={pickTask}
            onPoint={setPointedId}
            headline={headline}
            reason={way}
            small={order}
          />
        </Panel>

        <Panel
          title={selected ? selected.title : 'Step'}
          source={SAMPLE}
          className={styles.inspector}
          actions={selected ? <Meta>{selected.id}</Meta> : null}
        >
          {selected ? (
            <StepPanel plan={plan} task={selected} runs={PAST_RUNS_SAMPLE[selected.id]} wide={wide} />
          ) : (
            <Empty title="No step picked">
              <p>Pick a step in the graph.</p>
            </Empty>
          )}
        </Panel>

        <Panel
          title="Proof"
          source={SAMPLE}
          className={styles.proof}
          actions={<Meta>{`${conditions.filter((item) => item.met).length} of ${conditions.length} proven`}</Meta>}
        >
          <ProofLedger
            plan={plan}
            role={role}
            selectedId={selected?.id ?? null}
            wide={wide}
            onRole={pickRole}
            onPick={pickTask}
          />
        </Panel>

        {wide ? (
          <>
            <Panel title="Past runs" source={SAMPLE} className={styles.past}>
              <PastRuns plan={plan} forecast={forecast} />
            </Panel>
            <Panel title="Plan record" source={SAMPLE} className={styles.sources}>
              <PlanRecord plan={plan} onPick={pickTask} />
            </Panel>
          </>
        ) : null}
      </div>
    </>
  );
}
