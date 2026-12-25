import { useMemo, type ReactNode } from 'react';
import type { DeckTone } from '../../../components/deck';
import { Meta, StateChip, type Tone } from '../../../components/kit/kit';
import type { RequestDetail, RequestRun } from '../../../requests/requestContract';
import styles from './RequestPath.module.css';

interface Step {
  id: string;
  /** The step before it. The first step has none. */
  after: string | null;
  title: string;
  note: string;
  tone: DeckTone;
  word: string;
  run?: RequestRun;
}

const RUN_TONE: Record<string, DeckTone> = {
  running: 'run',
  stopping: 'run',
  succeeded: 'ok',
  failed: 'fail',
  unknown: 'wait',
};

/** The kit's chip has no "running" tone. The box carries it with its white edge. */
const chipTone = (tone: DeckTone): Tone => (tone === 'run' ? 'ok' : tone);

/** The runs as they are, or before the first run the tools that would start. */
function middle(request: RequestDetail): Step[] {
  const { runs, harnesses, lead_harness: lead } = request;
  const first = runs[0]?.run_id;
  if (first)
    return runs.map((run) => ({
      id: run.run_id,
      after: runs.some((other) => other.run_id === run.parent_run_id)
        ? run.parent_run_id
        : run.run_id === first
          ? 'order'
          : first,
      title: `${run.harness}, ${run.kind}`,
      note: run.run_id,
      tone: RUN_TONE[run.state] ?? 'idle',
      word: run.state,
      run,
    }));
  return harnesses.map((harness) => ({
    id: harness,
    after: harness === lead ? 'order' : lead,
    title: harness === lead ? `${harness}, lead` : harness,
    note: harness === lead ? 'reads the order first' : 'may help',
    tone: 'idle',
    word: 'not started',
  }));
}

function stepsOf(request: RequestDetail, end: { tone: Tone; word: string }): Step[] {
  const between = middle(request);
  const yes: Pick<Step, 'tone' | 'word'> =
    request.state === 'draft'
      ? { tone: 'wait', word: 'waits for you' }
      : request.runs.length || request.state === 'active'
        ? { tone: 'ok', word: 'given' }
        : { tone: 'idle', word: 'not known' };
  return [
    { id: 'order', after: null, title: 'Your yes', note: `hash ${request.digest.slice(0, 7)}`, ...yes },
    ...between,
    {
      id: 'result',
      after: null,
      title: request.kind === 'report' ? 'Report' : 'Code change',
      note: request.kind === 'report' ? 'text with sources' : 'not merged',
      ...(request.state === 'done' ? end : { tone: 'idle' as const, word: 'not there yet' }),
    },
  ];
}

/** Where the line leaves a box: this far from its left edge, as a part of a column. */
const FOOT = 0.12;

/** From the order through its runs to the result: one step down and to the right for each hand-over. */
export function RequestPath({
  request,
  end,
  stop,
}: {
  request: RequestDetail;
  end: { tone: Tone; word: string };
  /** The button that stops one run, for a run that can be stopped. */
  stop: (run: RequestRun) => ReactNode;
}) {
  const { placed, columns, lines } = useMemo(() => {
    const steps = stepsOf(request, end);
    const byId = new Map(steps.map((step) => [step.id, step]));
    const depth = (step: Step, seen: ReadonlySet<string> = new Set()): number => {
      const before = step.after && !seen.has(step.id) ? byId.get(step.after) : undefined;
      return before ? 1 + depth(before, new Set([...seen, step.id])) : 0;
    };
    const last = Math.max(...steps.map((step) => depth(step))) + 1;
    const boxes = steps.map((step, row) => ({ ...step, row, column: step.id === 'result' ? last : depth(step) }));
    const at = new Map(boxes.map((box) => [box.id, box]));
    const ends = boxes.filter((box) => box.id !== 'result' && !boxes.some((other) => other.after === box.id));
    const pairs = [
      ...boxes.flatMap((box) => (box.after ? [{ from: at.get(box.after)!, to: box }] : [])),
      ...ends.map((from) => ({ from, to: at.get('result')! })),
    ];
    return {
      placed: boxes,
      columns: last + 1,
      lines: pairs.map(({ from, to }) => ({
        id: `${from.id}-${to.id}`,
        lit: from.tone === 'ok' && to.tone !== 'idle',
        d: `M${from.column + FOOT} ${from.row + 0.5}V${to.row + 0.5}H${to.column + 0.02}`,
      })),
    };
  }, [request, end]);
  const free = Math.max(0, request.max_runs - request.runs_used);
  return (
    <section className={styles.path} aria-label="The way of this request">
      <div className={styles.head}>
        <h3>The way of this request</h3>
        <Meta>{`${request.runs_used} of ${request.max_runs} runs used, ${free} left`}</Meta>
      </div>
      <div className={styles.field}>
        <svg viewBox={`0 0 ${columns} ${placed.length}`} preserveAspectRatio="none" aria-hidden="true">
          {lines.map((line) => (
            <path key={line.id} d={line.d} data-lit={line.lit || undefined} />
          ))}
        </svg>
        <ol style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {placed.map((step) => (
            <li key={step.id} data-tone={step.tone} style={{ gridRow: step.row + 1, gridColumn: step.column + 1 }}>
              <span className={styles.step}>
                <b>{step.title}</b>
                <Meta>{step.note}</Meta>
                <StateChip tone={chipTone(step.tone)}>{step.word}</StateChip>
              </span>
              {step.run ? stop(step.run) : null}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
