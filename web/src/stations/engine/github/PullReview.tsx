import { useState } from 'react';
import { Btn, Meta, Panel, StateChip } from '../../../components/kit/kit';
import type { Pull, PullFile, PullTarget } from './githubContract';
import { isTestFile, pullKey, pullPick, pullStatus } from './pullStatus';
import styles from './PullReview.module.css';
import { treemap } from './treemap';
import { useGitHub } from './useGitHub';

type Act = 'approve' | 'merge';

const churn = (file: PullFile) => Math.max(1, file.additions + file.deletions);

/** Why a button is off, or null when GitHub would accept it. */
function blocked(act: Act, pull: Pull): string | null {
  if (pull.state !== 'open') return pull.state === 'draft' ? 'Draft' : 'Not open';
  if (act === 'approve') return pull.review === 'approved' ? 'Already approved' : null;
  if (pull.checks.some((c) => c.state === 'fail' || c.state === 'running')) return 'Checks not green';
  return pull.mergeable === true ? null : 'Not mergeable';
}

/** A check grid over the open pull requests, and the chosen one's patch as a map. */
export function PullReview({ className }: { className?: string }) {
  const github = useGitHub();
  const [chosen, setChosen] = useState(pullPick.key);
  const [confirm, setConfirm] = useState<{ act: Act; target: PullTarget } | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  // What GitHub already accepted, so a slow or cached re-read cannot offer it twice.
  const [done, setDone] = useState<readonly string[]>([]);
  const open = github.pulls.filter((p) => p.state === 'open' || p.state === 'draft');
  const pull = open.find((p) => pullKey(p) === chosen) ?? open[0];
  const names = [...new Set(open.flatMap((p) => p.checks.map((c) => c.name)))];
  const failed = github.source === 'denied' || github.source === 'unavailable';
  // A confirmation is only good for the commit it was opened on.
  const asking =
    confirm && pull && pullKey(confirm.target) === pullKey(pull) && confirm.target.headSha === pull.headSha ? confirm : null;
  const sent = (act: Act, target: PullTarget) => `${act} ${pullKey(target)} ${target.headSha}`;

  const run = async ({ act, target }: { act: Act; target: PullTarget }) => {
    setConfirm(null);
    setBusy(true);
    setNotice('Sending to GitHub…');
    try {
      const result = await github.bridge![act](target);
      if (result.ok) setDone((keys) => [...keys, sent(act, target)]);
      setNotice(result.ok ? `#${target.number} ${act === 'merge' ? 'merged' : 'approved'}.` : result.reason);
    } catch {
      setNotice('GitHub did not answer. Check the pull request before trying again.');
    }
    github.refresh();
    setBusy(false);
  };

  return (
    <Panel
      className={className}
      aria-label="Pull requests"
      title="Pull requests"
      meta={failed ? github.reason : `${open.length} open${github.source === 'sample' ? '' : ` · ${github.source}`}`}
    >
      {pull ? (
        <>
          <table className={styles.grid} aria-label="Checks by pull request">
            <thead>
              <tr>
                <th scope="col">PR</th>
                {names.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {open.map((p) => {
                const status = pullStatus(p);
                return (
                  <tr key={pullKey(p)} data-chosen={p === pull}>
                    <th scope="row">
                      <Btn
                        variant={p === pull ? 'chosen' : 'quiet'}
                        aria-pressed={p === pull}
                        data-testid={`pull-pick-${p.number}`}
                        onClick={() => {
                          setChosen(pullKey(p));
                          setConfirm(null);
                          setNotice('');
                        }}
                      >
                        #{p.number}
                      </Btn>
                    </th>
                    {names.map((name) => {
                      const state = p.checks.find((c) => c.name === name)?.state ?? 'skipped';
                      return (
                        <td key={name}>
                          <span className={styles.cell} data-state={state} role="img" aria-label={`${name} ${state}`} />
                        </td>
                      );
                    })}
                    <td>
                      <StateChip tone={status.tone}>{status.label}</StateChip>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className={styles.title}>
            <strong>{pull.title}</strong>
            <Meta>
              {pull.branch} → {pull.base} · {pull.behind} behind · {pull.files.length} files ·{' '}
              {pull.files.filter((f) => isTestFile(f.path)).length} test files
            </Meta>
          </div>

          <ul className={styles.map} aria-label={`Files changed in #${pull.number}`}>
            {treemap([...pull.files].sort((a, b) => churn(b) - churn(a)), churn).map(({ item, x, y, w, h }) => (
              <li
                key={item.path}
                data-test={isTestFile(item.path)}
                style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
                title={`${item.path} · +${item.additions} −${item.deletions}`}
              >
                <span className={styles.removed} style={{ height: `${(item.deletions / churn(item)) * 100}%` }} />
                <b>{item.path.split('/').pop()}</b>
                <small>
                  +{item.additions} −{item.deletions}
                </small>
              </li>
            ))}
          </ul>

          {asking ? (
            <div className={styles.confirm} role="alertdialog" aria-label="Confirm GitHub action">
              <span>
                {asking.act === 'merge'
                  ? `Merge #${pull.number} into ${pull.base} at ${asking.target.headSha.slice(0, 8)}? This cannot be undone here.`
                  : `Approve #${pull.number} at ${asking.target.headSha.slice(0, 8)}? This posts a review on GitHub.`}
              </span>
              <Btn variant="chosen" data-testid="pull-confirm" onClick={() => void run(asking)}>
                {asking.act === 'merge' ? 'Merge now' : 'Post approval'}
              </Btn>
              <Btn autoFocus onClick={() => setConfirm(null)}>
                Cancel
              </Btn>
            </div>
          ) : (
            <div className={styles.actions}>
              {(['approve', 'merge'] as const).map((act) => {
                const reason = !github.bridge
                  ? 'Needs the desktop app'
                  : done.includes(sent(act, pull))
                    ? 'Already sent'
                    : blocked(act, pull);
                return (
                  <Btn
                    key={act}
                    variant={act === 'merge' ? 'chosen' : 'outline'}
                    data-testid={`pull-${act}`}
                    disabled={busy || reason !== null}
                    title={reason ?? undefined}
                    onClick={() => {
                      setNotice('');
                      setConfirm({ act, target: { repo: pull.repo, number: pull.number, headSha: pull.headSha } });
                    }}
                  >
                    {act === 'merge' ? 'Merge' : 'Approve'}
                  </Btn>
                );
              })}
              <Meta>
                {github.bridge ? (blocked('merge', pull) ?? 'Each action asks first.') : 'Disabled · needs the desktop app.'}
              </Meta>
            </div>
          )}
          {notice ? (
            <p className={styles.notice} role="status">
              {notice}
            </p>
          ) : null}
        </>
      ) : (
        <Meta>{failed ? 'No pull request is shown.' : 'No open pull requests.'}</Meta>
      )}
    </Panel>
  );
}
