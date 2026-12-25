import { useMemo, useRef, useState } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Truth, type Source } from '../../../components/deck';
import { Verdict } from '../../../components/deck/Frame';
import { Btn, Meta, Segments, StateChip, type Tone } from '../../../components/kit/kit';
import { mapTaskStage, type SavantTask } from '../../../data/savant';
import type { CheckState, Pull } from '../github/githubContract';
import { isOld } from '../github/freshness';
import { pullKey } from '../github/pullStatus';
import type { GitHubView } from '../github/useGitHub';
import { RailGraph } from '../shared/FlowGraph';
import { BlastRadius } from './BlastRadius';
import { DiffView, type DiffHandle } from './DiffView';
import { evidenceOf, gitHubSource } from './evidence';
import { FreshPanel } from './FreshPanel';
import { HoldButton } from './HoldButton';
import { Proof } from './Proof';
import { Reviewers } from './Reviewers';
import { answerOf, riskOf } from './risk';
import { RiskScore } from './RiskScore';
import { AWAITING, gateView, machineOf, pullsFor } from './gates';
import { useNamedActions } from './useNamedActions';
import { useSeen } from './useSeen';
import { formatAge, formatUtcMinutes, shortSha } from './when';
import styles from './EngineApprovalView.module.css';

type Choice = 'approved' | 'held';
type View = 'diff' | 'proof';

const CHOICE_PREFIX = 'vetaos.approval.choice.';
const GATES_ARE_SAMPLE = 'Pipeline gates are a fixed sample.';
const SAMPLE: Source = { state: 'sample', asOf: null };
const CHECK_SIGNAL: Record<CheckState, { tone: Tone | 'run'; word: string }> = {
  pass: { tone: 'ok', word: 'passed' },
  fail: { tone: 'fail', word: 'failed' },
  running: { tone: 'run', word: 'running' },
  skipped: { tone: 'idle', word: 'skipped' },
};

/** The worst news first. */
const CHECK_ORDER: readonly CheckState[] = ['fail', 'running', 'skipped', 'pass'];

function recordChoice(taskId: string, decision: Choice, sent: string) {
  const example = !sent.startsWith('github:');
  try {
    window.localStorage?.setItem(
      `${CHOICE_PREFIX}${taskId}`,
      JSON.stringify({ decision, at: new Date().toISOString(), sent, example }),
    );
  } catch {
    // Storage can be unavailable; the visible choice still reports the result truthfully.
  }
}

const isDone = (task: SavantTask) => mapTaskStage(task.status) === 'done';

/** Workspace tasks in the graph's shape: real statuses and dependencies only. */
function sitsTasks(tasks: readonly SavantTask[]) {
  return tasks.map((task) => ({
    id: task.task_id,
    title: task.title,
    // Lanes by role, read from the "Engineer: …" title the same way Pipelines names its columns.
    role: task.title.includes(':') ? task.title.split(':')[0]! : 'Task',
    status: isDone(task)
      ? 'complete'
      : task.gateState === AWAITING
        ? 'approval'
        : // Held up only by the tasks before it: that is waiting, not a failure.
          task.status === 'blocked' && tasks.some((other) => task.depends_on.includes(other.task_id) && !isDone(other))
          ? 'waiting'
          : task.status,
    harness: task.harness,
    dependsOn: task.depends_on,
  }));
}

/** Why the verdict beside it stands as it does. A review on GitHub is not the verifier's own word. */
function verdictText(task: SavantTask, pull: Pull | undefined): string {
  const { word } = gateView(task.gateState);
  if (word === 'Verified') return 'This gate is marked verified.';
  if (word === 'Blocked') return 'This gate is blocked.';
  if (!pull) return 'No verdict is recorded in this sample.';
  const count = (state: CheckState) => pull.checks.filter((check) => check.state === state).length;
  const checks = (many: number, word: string) => `${many} ${word} ${many === 1 ? 'check' : 'checks'}`;
  const signed = {
    approved: `GitHub has an approval on #${pull.number}.`,
    changes: `A review on GitHub asks for changes on #${pull.number}.`,
    none: null,
  }[pull.review];
  const failing = count('fail') ? `${checks(count('fail'), 'failing')} on pull request #${pull.number}.` : null;
  if (failing) return signed ? `${failing} ${signed}` : failing;
  const running = count('running') ? checks(count('running'), 'running') : null;
  if (signed) return `${signed} ${running ? `Still ${running}.` : `${task.verifier} itself gave no verdict.`}`;
  return running ? `Waits on ${running} before signoff.` : `No signoff is recorded on pull request #${pull.number}.`;
}

/** The parts of a pull request the owner judges by, in one order, so that only a true change moves them. */
const partsOf = (pull: Pull) => ({
  target: pullKey(pull),
  commit: pull.headSha,
  checks: pull.checks.map((check) => `${check.name}:${check.state}`).sort(),
  review: pull.review,
  merge: [pull.mergeable, pull.behind],
  files: pull.files.map((file) => `${file.path}:${file.additions}:${file.deletions}`).sort(),
  rest: [pull.title, pull.branch, pull.base, pull.state, pull.canApprove],
});

/** What moved since the decision was opened, the weightiest part first. */
function movedText(seen: Pull, now: Pull): string {
  const [before, after] = [partsOf(seen), partsOf(now)];
  const moved = (part: keyof typeof before) => JSON.stringify(before[part]) !== JSON.stringify(after[part]);
  if (moved('target')) return `the pull request changed from ${before.target} to ${after.target}`;
  if (moved('commit')) return `the commit changed from ${shortSha(seen.headSha)} to ${shortSha(now.headSha)}`;
  if (moved('checks')) return 'its checks changed after you opened it';
  if (moved('review')) return 'its review on GitHub changed after you opened it';
  if (moved('merge')) return 'how it merges changed after you opened it';
  if (moved('files')) return 'its files changed after you opened it';
  return 'the pull request changed after you opened it';
}

const OLD_READ = 'This read of GitHub is too old to approve. Read GitHub again.';

/** Why there is nothing here an approval could be sent for. An example sends nothing, so it needs less. */
function noTarget(github: GitHubView, pull: Pull | undefined, fits: readonly Pull[]): string | null {
  // GitHub refuses these: a draft, a closed one, the owner's own. The contract says so with each pull request.
  if (pull && !pull.canApprove) return pull.approveReason ?? 'GitHub does not take an approval for this pull request.';
  if (!github.bridge) return null;
  if (!pull) {
    if (fits.length > 1) return `${fits.map(pullKey).join(' and ')} both fit this gate. Approve the right one on GitHub.`;
    return 'reason' in github
      ? 'No pull request could be read, so there is nothing to approve.'
      : 'No pull request is linked, so there is nothing to approve.';
  }
  if (github.source !== 'live') return OLD_READ;
  if (!pull.files.length) return 'GitHub listed no changed file, so there is nothing to judge.';
  if (!pull.checks.length) return 'GitHub listed no check, so nothing speaks for this commit.';
  return null;
}

/** One gate: the answer, the change itself, and the evidence for and against it. */
export function Decision({
  task,
  tasks,
  pull,
  github,
  snapshot,
  nowMs,
  wide,
  onPick,
}: {
  task: SavantTask;
  tasks: readonly SavantTask[];
  pull: Pull | undefined;
  github: GitHubView;
  snapshot: { state: 'live' | 'cached'; fetched_at: string } | null;
  nowMs: number;
  wide: boolean;
  onPick: (id: string) => void;
}) {
  const sample = github.source === 'sample';
  const live = snapshot?.state === 'live';
  // An approval goes out for what is kept here: one repository, number and commit, with the evidence shown.
  const lock = useSeen(pull ?? null, pull ? JSON.stringify(partsOf(pull)) : null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [result, setResult] = useState<{ text: string; tone: Tone } | null>(null);
  const [view, setView] = useState<View>('diff');
  const evidence = useMemo(() => (pull ? evidenceOf(pull, sample) : null), [pull, sample]);
  const [openPath, setOpenPath] = useState<string | null>(null);
  const diff = useRef<DiffHandle>(null);
  const approveRow = useRef<HTMLDivElement>(null);

  const risk = pull && evidence ? riskOf(task, pull, evidence) : null;
  const answer = answerOf(risk);
  const gate = gateView(task.gateState);
  const after = tasks.filter((other) => other.depends_on.includes(task.task_id));
  const pullSource = gitHubSource(github);
  const fits = pullsFor(task, github.pulls);
  const several = !pull && fits.length > 1;
  const noPull: Source = {
    state: 'unknown',
    asOf: null,
    reason: several ? 'More than one pull request fits this gate.' : 'No pull request is linked to this gate.',
  };
  /** Nobody could look, so "none" would be a guess. */
  const unread = !pull && pullSource.state === 'unknown';
  const changeSource: Source = pull || pullSource.state === 'unknown' ? pullSource : noPull;
  const quiet: Source = { ...changeSource, reason: changeSource.state === 'unknown' ? changeSource.reason : undefined };

  // The first panel says why nothing is known. The others only say that, not the same reason again.
  const evidenceSource: Source = quiet.state === 'unknown' ? { ...quiet, reason: 'No change is read.' } : quiet;

  const lockReason = !lock.changed
    ? null
    : pull
      ? `Locked: ${movedText(lock.seen!, pull)}.`
      : `Locked: commit ${shortSha(lock.seen!.headSha)} can no longer be read.`;
  const refused = noTarget(github, pull, fits);
  const cachedReason =
    snapshot && !live
      ? `Cached · ${formatAge(snapshot.fetched_at, nowMs)}. Last confirmed ${formatUtcMinutes(
          snapshot.fetched_at,
        )}. Recheck before approving.`
      : null;
  const closed = !snapshot
    ? 'Approve and Hold work in the desktop app, once it reads the run record.'
    : (cachedReason ?? (busy ? 'An answer is on its way.' : null));

  const approve = async () => {
    if (!live || closed || lockReason || refused) return;
    // The timer that ends a read can be late, so the last word is the clock's.
    if (github.source === 'live' && isOld(github.fetchedAt, Date.now())) return setResult({ text: OLD_READ, tone: 'wait' });
    const target = lock.seen;
    setBusy(true);
    setAsked(false);
    setResult(null);
    if (github.bridge && target) {
      try {
        const reply = await github.bridge.approve({ repo: target.repo, number: target.number, headSha: target.headSha });
        if (reply.ok) {
          recordChoice(task.task_id, 'approved', `github:${pullKey(target)}`);
          setResult({ text: `Sent to GitHub · approval of #${target.number} accepted.`, tone: 'ok' });
        } else {
          setResult({ text: `GitHub refused. ${reply.reason}`, tone: 'fail' });
        }
      } catch {
        // Nobody knows if it arrived. That waits for the owner; it is not a failure.
        setResult({ text: 'GitHub did not answer. Check the pull request before trying again.', tone: 'wait' });
      }
    } else {
      recordChoice(task.task_id, 'approved', 'local');
      setResult({ text: 'Example choice recorded locally · Approve. Nothing was sent.', tone: 'ok' });
    }
    setBusy(false);
  };

  const other = (id: string) => (id && id !== task.task_id ? `Open ${id} first` : null);
  const approveAction: NamedAction = {
    name: 'approval.approve',
    label: () => `Ask to approve ${task.title}${pull ? `, ${pullKey(pull)} at ${shortSha(pull.headSha)}` : ''}. It still needs your hold`,
    blocked: (id) => other(id) ?? closed ?? lockReason ?? refused,
    // Pressing by name never approves. It brings the owner to the button, which wants the full hold.
    run: () => {
      setAsked(true);
      approveRow.current?.querySelector('button')?.focus();
    },
  };
  const holdBack: NamedAction = {
    name: 'approval.holdBack',
    label: () => `Hold back ${task.title}. Nothing is sent`,
    blocked: (id) => other(id) ?? closed,
    run: () => {
      recordChoice(task.task_id, 'held', 'local');
      setAsked(false);
      setResult({
        text: github.bridge
          ? 'Held locally. Nothing was sent to GitHub or the Engine.'
          : 'Example choice recorded locally · Hold. Nothing was sent.',
        tone: 'idle',
      });
    },
  };
  const takeCommit: NamedAction = {
    name: 'approval.takeCommit',
    label: () => (pull ? `Judge the new commit ${shortSha(pull.headSha)}` : 'Judge the new commit'),
    blocked: () => (!lock.changed ? 'Nothing changed since you opened it' : pull ? null : 'No new commit can be read'),
    run: () => {
      lock.take();
      setResult(null);
      setAsked(false);
    },
  };
  const openPlace: NamedAction = {
    name: 'approval.openPlace',
    label: (place) => `Open ${place || 'a place'} in the diff`,
    blocked: (place) => {
      const path = place.slice(0, place.lastIndexOf(':'));
      return evidence?.files.some((file) => file.path === path) ? null : 'Name a file of this change and a line';
    },
    run: (place) => {
      const cut = place.lastIndexOf(':');
      setView('diff');
      diff.current?.open(place.slice(0, cut), Math.max(0, Number(place.slice(cut + 1)) - 1 || 0));
    },
  };
  useNamedActions([approveAction, holdBack, takeCommit, openPlace]);

  const proof = <Proof task={task} pull={pull} sample={sample || !pull} wide={wide} />;
  // Without the text of a change there is room for the proof and the plan under the map.
  const noText = !evidence?.drawn;
  const tabs = !wide && !noText;
  const context = (
    <div className={styles.beside} data-room={noText || undefined}>
      {wide ? null : proof}
      <section className={styles.sits} aria-label="Where this sits" data-testid="g03-where">
        <div className={styles.mixed}>
          <h3>Where this sits</h3>
          {quiet.state === 'sample' ? null : <Truth source={SAMPLE} />}
        </div>
        <RailGraph tasks={sitsTasks(tasks)} selectedId={task.task_id} onPick={onPick} />
      </section>
      {wide ? proof : null}
    </div>
  );
  const additions = pull?.files.reduce((sum, file) => sum + file.additions, 0) ?? 0;
  const deletions = pull?.files.reduce((sum, file) => sum + file.deletions, 0) ?? 0;

  return (
    <>
      <FreshPanel
        hero
        title="Is this safe to accept?"
        source={quiet}
        data-testid="g03-detail"
        className={styles.hero}
      >
        <header className={styles.answer} data-tone={answer.tone}>
          <div className={styles.said}>
            <h2 className={styles.verdict}>{answer.word}</h2>
            <p>{answer.why}</p>
          </div>
          <div className={styles.what}>
            <span className={styles.mixed}>
              <b>{task.title}</b>
              {/* The gate is a sample, also when the change around it is read from GitHub. */}
              {quiet.state === 'sample' ? null : <Truth source={SAMPLE} />}
            </span>
            <Meta>{`${task.harness} on ${machineOf(task.harness)} · ${task.priority}`}</Meta>
            <Meta>{`${task.task_id} · ${task.elapsed} of ${task.budget}`}</Meta>
            {pull ? (
              <span title={pull.title}>
                <Meta>{`${pullKey(pull)} ${pull.branch} → ${pull.base}`}</Meta>
              </span>
            ) : (
              <Meta>{unread ? 'Pull request not known.' : several ? `${fits.map(pullKey).join(', ')}: not known which.` : 'No pull request is linked.'}</Meta>
            )}
          </div>
          <div className={styles.decide} ref={approveRow}>
            {snapshot ? (
              <div className={styles.decisionActions}>
                <HoldButton
                  className={styles.bigBtn}
                  data-testid="g03-approve"
                  disabled={closed !== null || lock.changed || refused !== null}
                  aria-describedby="g03-approve-reason"
                  action={approveAction}
                  arg={task.task_id}
                  onHeld={() => void approve()}
                >
                  Approve
                  {lock.seen ? <code className={styles.sha}>{shortSha(lock.seen.headSha)}</code> : null}
                </HoldButton>
                <Btn
                  className={styles.bigBtn}
                  data-testid="g03-hold"
                  disabled={busy || !live}
                  aria-describedby="g03-approve-reason"
                  action={holdBack}
                  arg={task.task_id}
                >
                  Hold back
                </Btn>
              </div>
            ) : null}
            {result ? (
              <p className={styles.result} data-tone={result.tone} role="status" data-testid="g03-choice-result">
                {result.text}
              </p>
            ) : null}
            {lockReason ? (
              <div id="g03-approve-reason" className={styles.lock} role="alert" data-testid="g03-lock">
                <StateChip tone="wait">
                  <span className={styles.broke}>{lockReason}</span>
                </StateChip>
                {pull ? (
                  <Btn action={takeCommit} data-testid="g03-take-commit">
                    {`Judge ${shortSha(pull.headSha)} now`}
                  </Btn>
                ) : null}
              </div>
            ) : result ? null : (
              <Meta>
                <span id="g03-approve-reason" data-testid="g03-approve-reason" data-asked={asked || undefined}>
                  {closed ?? refused ?? (asked ? 'Keep Approve pressed until the bar is full.' : 'Keep Approve pressed for 0.8 s.')}
                </span>
              </Meta>
            )}
            <p className={styles.warning} data-testid="g03-warning">
              <span className={styles.caution} aria-hidden="true">▲</span> Irreversible effect. Approved runs cannot be
              replayed. A stop may leave partial results.
            </p>
          </div>
        </header>
        <div className={styles.facts}>
          <ul className={styles.checks} aria-label="Checks">
            <li>Checks</li>
            {pull?.checks.length ? (
              CHECK_ORDER.filter((state) => pull.checks.some((check) => check.state === state)).map((state) => (
                <li key={state}>
                  <Verdict signal={CHECK_SIGNAL[state]} />
                  <span>
                    {pull.checks
                      .filter((check) => check.state === state)
                      .map((check) => check.name)
                      .join(', ')}
                  </span>
                </li>
              ))
            ) : (
              <li>
                <Meta>{unread ? 'not known' : 'none listed'}</Meta>
              </li>
            )}
          </ul>
          {tabs ? (
            <Segments<View>
              ariaLabel="What to look at"
              kind="tab"
              value={view}
              onSelect={setView}
              options={[
                { value: 'diff', label: 'Diff', testId: 'g03-view-diff' },
                { value: 'proof', label: 'Proof', testId: 'g03-view-proof' },
              ]}
            />
          ) : null}
          <p className={styles.checker}>
            <span className="sr-only">Verifier verdict</span>
            <StateChip tone={gate.tone}>{`${task.verifier} · ${gate.word}`}</StateChip>
            <Meta>{verdictText(task, pull)}</Meta>
            {quiet.state === 'sample' ? null : <Truth source={SAMPLE} />}
          </p>
        </div>

        {pull && evidence ? (
          <section className={styles.change} aria-label="Files changed" hidden={tabs && view === 'proof'}>
            <DiffView
              ref={diff}
              key={`${pull.repo}#${pull.number}`}
              label={`Files changed in #${pull.number}`}
              files={evidence.files}
              notes={evidence.reviews}
              untested={evidence.untested}
              onOpen={setOpenPath}
              footnote={
                <Meta>
                  {`${pull.files.length} files, +${additions} −${deletions}. ${
                    sample
                      ? `Example diff: the map draws the ${evidence.drawn} made-up lines.`
                      : 'GitHub gives only counts here. Open the pull request for the code.'
                  }`}
                </Meta>
              }
            >
              {tabs ? null : context}
            </DiffView>
          </section>
        ) : (
          <section className={styles.nothing} aria-label="Files changed" hidden={tabs && view === 'proof'}>
            <Meta>
              {unread
                ? 'The change was not read. Its map belongs here.'
                : several
                  ? 'More than one pull request fits this gate, so none is drawn.'
                  : 'No files are attached to this request, so there is no change to draw.'}
            </Meta>
            <div className={styles.dark} aria-hidden="true" />
            {tabs ? null : context}
          </section>
        )}
        {tabs && view === 'proof' ? context : null}
      </FreshPanel>

      <section className={styles.side} aria-label="Evidence" data-testid="g03-evidence">
        <BlastRadius
          evidence={evidence}
          waiting={after}
          open={openPath ?? evidence?.files[0]?.path ?? null}
          source={
            changeSource.state === 'live' || changeSource.state === 'stale'
              ? { state: 'sample', asOf: null, reason: `Files are from GitHub. ${GATES_ARE_SAMPLE}` }
              : evidenceSource
          }
        />
        <RiskScore risk={risk} source={evidenceSource} onPlace={openPlace} />
        <Reviewers
          evidence={evidence}
          pull={pull}
          onPlace={openPlace}
          source={
            pull && !evidence?.reviews
              ? { state: 'unknown', asOf: null, reason: 'GitHub gives one word here. Names and quotes are not read.' }
              : evidenceSource
          }
        />
      </section>
    </>
  );
}
