import type { NamedAction } from '../../../actions/namedActions';
import { Btn, KeyValue, Meta } from '../../../components/kit/kit';
import { Ago } from './Ago';
import { clock, shortSha, type DeckCommit, type DeckIssue, type DeckRun, type FlakyJob } from './deckModel';
import { Mark } from './Mark';
import styles from './PullDetail.module.css';

/** A button of the screen with the reason beside it when it is off. */
function Act({ action, arg, children }: { action: NamedAction; arg: string; children: string }) {
  return (
    <div className={styles.acts}>
      <Btn action={action} arg={arg}>
        {children}
      </Btn>
      <Meta className={styles.why}>{action.blocked?.(arg)}</Meta>
    </div>
  );
}

export function CommitDetail({ commit, repo, from, diff }: { commit: DeckCommit; repo: string; from: string | null; diff: NamedAction }) {
  return (
    <>
      <div className={styles.head}>
        <strong>{commit.title}</strong>
        <Meta>
          <Ago at={commit.at} from={from} />
        </Meta>
      </div>
      <KeyValue
        rows={[
          ['Written by', commit.kind === 'agent' ? 'an agent' : 'a person'],
          ['Account', commit.author ?? 'not known'],
          ['Commit', shortSha(commit.sha)],
          ['Repository', repo],
          ['Released', 'not yet'],
        ]}
      />
      <Act action={diff} arg={commit.sha}>
        Open the diff
      </Act>
    </>
  );
}

export interface RunFacts {
  run: Omit<DeckRun, 'attempt'> & { attempt: number | null };
  repo: string;
  workflow: string;
  event: string | null;
  sha: string;
  branch: string | null;
  createdAt: string | null;
  flaky: FlakyJob[];
}

const WORD = { pass: 'passed', fail: 'failed', running: 'running', skipped: 'skipped' };

export function RunDetail({ facts, from, again }: { facts: RunFacts; from: string | null; again: NamedAction }) {
  const { run, flaky } = facts;
  return (
    <>
      <div className={styles.head}>
        <strong>{facts.workflow}</strong>
        <span className={styles.state}>
          <Mark state={run.state ?? 'unknown'} />
          {run.state ? WORD[run.state] : 'state not known'}
          {run.seconds === null ? '' : ` in ${clock(run.seconds)}`}
        </span>
        <Meta>
          <Ago at={facts.createdAt} from={from} before="started" />
        </Meta>
      </div>
      <KeyValue
        rows={[
          ['Started by', facts.event === null ? 'not known' : facts.event.replace('_', ' ')],
          ['Commit', shortSha(facts.sha)],
          ['Branch', facts.branch ?? 'not known'],
          ['Attempt', run.attempt ?? 'not known'],
          ['Repository', facts.repo],
        ]}
      />
      {flaky.map((job) => (
        <div key={job.job} className={styles.head}>
          <span className={styles.state}>
            <Mark state="wait" />
            {job.job} failed {job.failures} {job.failures === 1 ? 'time' : 'times'}, then passed
          </span>
          {job.steps.length ? <Meta>{`Step: ${job.steps.join(', ')}`}</Meta> : null}
          {job.tests?.map((test) => (
            <Meta key={`${test.path} ${test.line} ${test.text}`}>
              {test.path}
              {test.line === null ? '' : `:${test.line}`} · {test.text}
            </Meta>
          ))}
          {job.tests === null ? <Meta>Which test it was is not known.</Meta> : null}
        </div>
      ))}
      <Act action={again} arg={String(run.id)}>
        Run again
      </Act>
    </>
  );
}

export function IssueDetail({ issue, plan }: { issue: DeckIssue; plan: NamedAction }) {
  const days = (value: number | null) => (value === null ? 'not known' : `${value} ${value === 1 ? 'day' : 'days'}`);
  return (
    <>
      <div className={styles.head}>
        <strong>
          #{issue.number} {issue.title}
        </strong>
        {issue.stale ? (
          <span className={styles.state} data-wait="">
            <Mark state="wait" />
            stale
          </span>
        ) : null}
      </div>
      <KeyValue
        rows={[
          ['Labels', issue.labels.join(', ') || 'none'],
          ['Open for', days(issue.ageDays)],
          ['No news for', days(issue.idleDays)],
          ['Written by', issue.author ?? 'not known'],
          ['Repository', issue.repo],
        ]}
      />
      <Act action={plan} arg={issue.key}>
        Make a plan task
      </Act>
    </>
  );
}
