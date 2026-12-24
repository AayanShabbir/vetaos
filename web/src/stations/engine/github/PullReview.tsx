import { useState } from 'react';
import { Btn, Meta, Panel, Segments, StateChip } from '../../../components/kit/kit';
import type { Pull, PullFile, PullTarget } from './githubContract';
import { checksByName, isTestFile, listedPulls, pullKey, pullPick, pullStatus } from './pullStatus';
import styles from './PullReview.module.css';
import { treemap } from './treemap';
import { useGitHub } from './useGitHub';

type Act = 'approve' | 'merge';

/** More tiles than this are too small to read. */
const TILES = 24;

const churn = (file: PullFile) => Math.max(1, file.additions + file.deletions);

/** Why a button is off, or null when GitHub would accept it. */
function blocked(act: Act, pull: Pull): string | null {
  if (pull.state !== 'open') return pull.state === 'draft' ? 'This pull request is still a draft.' : 'This pull request is not open.';
  if (act === 'approve') {
    if (!pull.canApprove) return pull.approveReason ?? 'GitHub would refuse this approval.';
    return pull.review === 'approved' ? 'Already approved.' : null;
  }
  if (pull.checks.some((c) => c.state === 'fail' || c.state === 'running')) return 'Checks are not green.';
  return pull.mergeable === true ? null : 'GitHub cannot merge this yet.';
}

/** A check grid over one repository's pull requests, and the chosen one's patch as a map. */
export function PullReview({ className }: { className?: string }) {
  const github = useGitHub();
  const [chosen, setChosen] = useState(pullPick.key);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  // What GitHub already accepted, so a slow or cached re-read cannot offer it twice.
  const [done, setDone] = useState<readonly string[]>([]);
  const { open, list } = listedPulls(github.pulls);
  const pull = list.find((p) => pullKey(p) === chosen) ?? list[0];
  const repos = [...new Set(list.map((p) => p.repo))];
  const rows = list.filter((p) => p.repo === pull?.repo);
  const names = [...new Set(rows.flatMap((p) => p.checks.map((c) => c.name)))];
  const files = pull ? [...pull.files].sort((a, b) => churn(b) - churn(a)) : [];
  const failed = github.source === 'denied' || github.source === 'unavailable';
  const sent = (act: Act, target: PullTarget) => `${act} ${pullKey(target)} ${target.headSha}`;

  const choose = (key: string) => {
    setChosen(key);
    setNotice('');
  };

  // The desktop app shows its own confirmation, with the repository, number and commit, before it writes.
  const run = async (act: Act, target: PullTarget) => {
    setBusy(true);
    setNotice('Waiting for GitHub…');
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
      meta={
        failed
          ? github.reason
          : `${open ? `${list.length} open` : 'None open · recent'}${github.source === 'sample' ? '' : ` · ${github.source}`}`
      }
    >
      {pull ? (
        <>
          {repos.length > 1 ? (
            <Segments<string>
              ariaLabel="Repository"
              value={pull.repo}
              onSelect={(repo) => choose(pullKey(list.find((p) => p.repo === repo)!))}
              options={repos.map((repo) => ({ value: repo, label: repo.split('/').pop()! }))}
            />
          ) : null}
          <div className={styles.gridFrame}>
            <table className={styles.grid} aria-label="Checks by pull request">
              <thead>
                <tr>
                  <th scope="col">PR</th>
                  {names.map((name) => (
                    <th key={name} scope="col" title={name}>
                      {name}
                    </th>
                  ))}
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const status = pullStatus(p);
                  const states = checksByName(p.checks);
                  return (
                    <tr key={pullKey(p)} data-chosen={p === pull}>
                      <th scope="row">
                        <Btn
                          variant={p === pull ? 'chosen' : 'quiet'}
                          aria-pressed={p === pull}
                          data-testid={`pull-pick-${p.number}`}
                          onClick={() => choose(pullKey(p))}
                        >
                          #{p.number}
                        </Btn>
                      </th>
                      {names.map((name) => {
                        const state = states.get(name) ?? 'skipped';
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
          </div>

          <div className={styles.title}>
            <strong>{pull.title}</strong>
            <Meta>
              {pull.branch} → {pull.base}
              {pull.behind === null ? '' : ` · ${pull.behind} behind`} · {pull.files.length} files ·{' '}
              {pull.files.filter((f) => isTestFile(f.path)).length} test files
              {files.length > TILES ? ` · ${TILES} largest shown` : ''}
            </Meta>
          </div>

          <ul className={styles.map} aria-label={`Files changed in #${pull.number}`}>
            {treemap(files.slice(0, TILES), churn).map(({ item, x, y, w, h }) => (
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

          <div className={styles.actions}>
            {(['approve', 'merge'] as const).map((act) => {
              const reason = !github.bridge
                ? 'Needs the desktop app.'
                : done.includes(sent(act, pull))
                  ? 'Already sent.'
                  : blocked(act, pull);
              return (
                <Btn
                  key={act}
                  variant={act === 'merge' ? 'chosen' : 'outline'}
                  data-testid={`pull-${act}`}
                  disabled={busy || reason !== null}
                  title={reason ?? undefined}
                  onClick={() => void run(act, { repo: pull.repo, number: pull.number, headSha: pull.headSha })}
                >
                  {act === 'merge' ? 'Merge' : 'Approve'}
                </Btn>
              );
            })}
            <Meta className={styles.why}>
              {!github.bridge
                ? 'Disabled · needs the desktop app.'
                : ([blocked('approve', pull), blocked('merge', pull)].filter((r, i, all) => r && all.indexOf(r) === i).join(' ') ||
                  'The app asks before it sends.')}
            </Meta>
          </div>
          {notice ? (
            <p className={styles.notice} role="status">
              {notice}
            </p>
          ) : null}
        </>
      ) : (
        <Meta>{failed ? 'No pull request is shown.' : 'No pull requests.'}</Meta>
      )}
    </Panel>
  );
}
