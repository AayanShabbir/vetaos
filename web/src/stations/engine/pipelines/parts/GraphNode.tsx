import type { KeyboardEvent, PointerEvent } from 'react';
import { hueProps } from '../../../../components/kit/kit';
import { canonicalHarnessName, HARNESS_SPECS } from '../../../../data/harnesses';
import { formatPriorityLabel, type PipelineNodeLayout } from '../../../../data/savant';
import { HARNESS_SAMPLE } from '../../overview/overviewSample';
import { EVENT_MARK, PHASE } from '../run/phases';
import { phaseAt, spentAt, type Run } from '../run/runModel';
import { CARD_TALL } from '../run/graphGeometry';
import { fmtDuration, parseElapsed } from './runTimelineModel';
import { StateWord } from './StateMark';
import styles from './PipelineGraph.module.css';

const fmtBudget = (seconds: number) => (seconds % 60 ? fmtDuration(seconds) : `${seconds / 60}m`);

const PRIORITY: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };

/** A task card: who, what, on which machine, its state, and how much of its budget is spent. */
export function GraphNode({
  node,
  run,
  at,
  width,
  height,
  number,
  selected,
  critical,
  chain,
  onOpen,
  onGrab,
}: {
  node: PipelineNodeLayout;
  run: Run;
  at: number | null;
  width: number;
  height: number;
  /** Set when two tasks share a title. */
  number: number | null;
  selected: boolean;
  critical: boolean;
  /** The part this task plays in the failure that is taken apart. */
  chain: 'first' | 'link' | 'last' | null;
  onOpen: () => void;
  onGrab: (event: PointerEvent<SVGGElement>) => void;
}) {
  const id = String(node.task.task_id);
  const task = run.rows.get(id)?.task ?? node.task;
  const phase = phaseAt(run, id, at);
  const harness = canonicalHarnessName(String(task.harness || 'AGY'));
  const spec = HARNESS_SPECS.find((item) => item.name === harness);
  const slug = spec?.id ?? 'antigravity';
  const hue = hueProps(slug);
  const deps = task.depends_on?.length ?? 0;
  const title = `${number ? `#${number} ` : ''}${task.title || id}`;
  const priority = String(task.priority || 'medium').toLowerCase();
  const spent = spentAt(run, id, at);
  const budget = parseElapsed(task.budget);
  const row = run.rows.get(id);
  const now = at ?? run.end;
  const inside =
    height >= CARD_TALL
      ? run.events.filter(
          (event) =>
            event.taskId === id &&
            (at === null || (!event.late && event.at !== null && event.at <= at)),
        )
      : null;
  const narrow = width < 140;
  const over = spent !== null && budget > 0 && spent > budget;

  return (
    <g
      className={`pipeline-node ${styles.node} ${hue.className}`}
      transform={`translate(${node.x}, ${node.y})`}
      data-task-node={id}
      data-stage={node.stageKey}
      data-phase={phase}
      data-priority={priority}
      data-harness={hue['data-harness']}
      data-selected={selected || undefined}
      data-critical={critical || undefined}
      data-chain={chain ?? undefined}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      aria-label={`${task.title || id}${number ? ` · Card ${number}` : ''} · ${PHASE[phase].word}${critical ? ' · on the critical path' : ''}`}
      onPointerDown={onGrab}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      onKeyDown={(event: KeyboardEvent<SVGGElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        onOpen();
      }}
    >
      <title>{task.title || 'Untitled task'}</title>
      <foreignObject width={width} height={height} className={styles.sheet}>
        <div className={styles.card}>
          <span className={styles.who}>
            <span>{harness}</span>
            <svg viewBox="0 0 11 8" className={styles.priority} aria-hidden="true">
              <title>{`${formatPriorityLabel(priority)} priority`}</title>
              {[0, 1, 2].map((bar) => (
                <path
                  key={bar}
                  data-on={bar < (PRIORITY[priority] ?? 1) || undefined}
                  d={`M${bar * 4} ${5 - bar * 2.5}h3V8h-3z`}
                />
              ))}
            </svg>
          </span>
          <strong className={styles.title}>{title}</strong>
          <span className={styles.info}>{spec?.model ?? 'Model not known'}</span>
          <span className={styles.info}>
            {HARNESS_SAMPLE[slug]?.machine ?? 'Machine not known'} ·{' '}
            {`${deps} dep${deps === 1 ? '' : 's'}`}
          </span>
          {inside ? (
            <span className={styles.inside}>
              {inside.slice(-3).map((event) => (
                <span key={event.id} data-tone={event.tone}>
                  <span>{event.clock}</span> {EVENT_MARK[event.tone]}
                  {event.text}
                </span>
              ))}
              {inside.length ? null : 'Nothing was written yet'}
            </span>
          ) : null}
          <span className={styles.state}>
            <StateWord phase={phase}>
              {chain === 'first'
                ? width < 152
                  ? 'First fault'
                  : 'First bad event'
                : phase === 'done' &&
                    !narrow &&
                    at === null &&
                    String(task.gateState).toUpperCase() === 'VERIFIED'
                  ? 'Done, verified'
                  : phase === 'approval' && width < 136
                    ? 'Asks you'
                    : PHASE[phase].word}
            </StateWord>
            {width >= 208 && spent !== null ? (
              <span className={styles.time}>
                {fmtDuration(spent)}
                {budget && width >= 264 ? (
                  <span className={styles.budget}> of {fmtBudget(budget)}</span>
                ) : null}
              </span>
            ) : null}
          </span>
          <span className={styles.lane} data-over={over || undefined}>
            {spent && budget ? (
              <span
                className={styles.spent}
                style={{ width: `${Math.min(100, (spent / budget) * 100)}%` }}
              />
            ) : null}
            {row?.start != null && budget
              ? run.events.map((event) =>
                  event.taskId !== id ||
                  event.late ||
                  event.at === null ||
                  event.at > now ? null : (
                    <span
                      key={event.id}
                      className={styles.step}
                      data-tone={event.tone}
                      style={{
                        left: `${Math.min(100, ((event.at - row.start!) / budget) * 100)}%`,
                      }}
                    />
                  ),
                )
              : null}
          </span>
        </div>
      </foreignObject>
    </g>
  );
}
