import { useEffect, useRef, useState } from 'react';
import { Truth } from '../../../components/deck';
import { Btn, Meta, Segments, type Tone } from '../../../components/kit/kit';
import type { NamedAction } from '../../../actions/namedActions';
import type { SavantTask } from '../../../data/savant';
import type { CheckState, Pull } from '../github/githubContract';
import { useNamedActions } from './useNamedActions';
import styles from './Proof.module.css';

type ProofTab = 'engineer' | 'verifier';

const CHECK_TONE: Record<CheckState, Tone | 'run'> = { pass: 'ok', fail: 'fail', running: 'run', skipped: 'idle' };

function parseStep(line: string): { time: string; tag: string; text: string } {
  const match = /^(\d{2}:\d{2}:\d{2})\s+\[([^\]]+)\]\s*(.*)$/.exec(line);
  return match ? { time: match[1]!, tag: match[2]!, text: match[3]! } : { time: '', tag: 'step', text: line };
}

function verdictTone(gate: string): Tone {
  if (gate === 'VERIFIED') return 'ok';
  if (gate === 'AWAITING APPROVAL') return 'wait';
  return gate === 'BLOCKED' ? 'fail' : 'idle';
}

interface ProofOf {
  task: SavantTask;
  pull: Pull | undefined;
  /** False when the change comes from GitHub: then the example steps say nothing about it. */
  sample: boolean;
  wide: boolean;
}

function ProofLog({ kind, task, pull, sample, follow, wide }: ProofOf & { kind: ProofTab; follow: boolean }) {
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (follow && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [follow, kind, task.task_id]);

  const lines =
    kind === 'engineer'
      ? (sample || !pull ? task.stepLog : []).map(parseStep).map(({ time, tag, text }) => ({ time, name: tag, text, tone: 'idle' as const }))
      : [
          ...(pull?.checks ?? []).map((check) => ({ time: '', name: `check ${check.name}`, text: check.state, tone: CHECK_TONE[check.state] })),
          { time: '', name: 'verdict', text: `${task.verifier} · ${task.gateState}`, tone: verdictTone(task.gateState) },
          ...(pull ? [] : [{ time: '', name: 'checks', text: 'No check list in this sample', tone: 'idle' as const }]),
        ];
  return (
    <div
      ref={logRef}
      className={styles.log}
      data-testid={wide ? `proof-log-${kind}` : 'proof-log'}
      data-follow={follow}
      role="log"
      tabIndex={0}
      aria-label={kind === 'engineer' ? 'Engineer example output' : 'Verifier example output'}
    >
      {lines.length ? (
        lines.map((line, index) => (
          <div key={index} className={styles.line}>
            <span className={styles.time}>{line.time}</span>
            <span className={styles.name}>{line.name}</span>
            <span className={styles.out} data-tone={line.tone}>
              {line.text}
            </span>
          </div>
        ))
      ) : (
        <Meta>{sample || !pull ? 'No steps recorded in this sample.' : 'Unknown: the steps behind this commit are not read.'}</Meta>
      )}
    </div>
  );
}

/** What the engineer and the verifier wrote down while they worked. */
export function Proof({ task, pull, sample, wide }: ProofOf) {
  const [picked, setTab] = useState<ProofTab | null>(null);
  // A live commit has checks but no steps, so it opens on the checks.
  const tab = picked ?? (sample || !pull ? 'engineer' : 'verifier');
  const [follow, setFollow] = useState(true);
  const followTail: NamedAction = {
    name: 'approval.followTail',
    label: () => (follow ? 'Stop following the end of the log' : 'Follow the end of the log'),
    run: () => setFollow((value) => !value),
  };
  useNamedActions([followTail]);
  const log = (kind: ProofTab) => <ProofLog key={kind} kind={kind} task={task} pull={pull} sample={sample} follow={follow} wide={wide} />;
  return (
    <section className={styles.proof} data-testid="proof-pane" aria-label="Proof log">
      <header className={styles.head}>
        <h3>Proof</h3>
        <Btn data-testid="proof-follow" aria-pressed={follow} variant={follow ? 'outline' : 'quiet'} action={followTail}>
          {follow ? '■ Follow tail' : '□ Follow tail'}
        </Btn>
        <Truth source={{ state: 'sample', asOf: null }} />
      </header>
      <Meta>
        {sample || !pull ? 'Example output · not a live terminal' : 'Checks are from GitHub. The verdict is an example.'}
      </Meta>
      {wide ? (
        <>
          <h4>Engineer: steps</h4>
          {log('engineer')}
          <h4>Verifier: checks and verdict</h4>
          {log('verifier')}
        </>
      ) : (
        <>
          <Segments<ProofTab>
            ariaLabel="Proof log tab"
            kind="tab"
            value={tab}
            onSelect={setTab}
            options={[
              { value: 'engineer', label: 'Engineer', testId: 'proof-tab-engineer' },
              { value: 'verifier', label: 'Verifier', testId: 'proof-tab-verifier' },
            ]}
          />
          {log(tab)}
        </>
      )}
    </section>
  );
}
