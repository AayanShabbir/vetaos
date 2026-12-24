import { Meta, Panel, Row, RowList, StateChip } from '../../../components/kit/kit';
import { useStation } from '../../../shell/useStation';
import { CheckDots } from './CheckDots';
import styles from './github.module.css';
import { pullPick, pullStatus } from './pullStatus';
import { useGitHub } from './useGitHub';

/** Open pull requests with their checks, and the last two weeks of commits. */
export function GitHubPanel({ className }: { className?: string }) {
  const github = useGitHub();
  const { selectEngineTab } = useStation();
  const open = github.pulls.filter((p) => p.state === 'open' || p.state === 'draft');
  const top = Math.max(1, ...github.commitsPerDay);
  const failed = github.source === 'denied' || github.source === 'unavailable';

  return (
    <Panel
      className={className}
      aria-label="GitHub"
      title="GitHub"
      meta={failed ? github.reason : `${open.length} open pull requests${github.source === 'sample' ? '' : ` · ${github.source}`}`}
    >
      <RowList aria-label="Pull requests">
        {open.map((pull) => {
          const status = pullStatus(pull);
          return (
            <li key={`${pull.repo}#${pull.number}`}>
              <Row
                title={`#${pull.number} ${pull.title}`}
                meta={
                  <span className={styles.meta}>
                    <CheckDots checks={pull.checks} />
                    {pull.behind ? `${pull.behind} behind` : pull.branch}
                  </span>
                }
                trailing={<StateChip tone={status.tone}>{status.label}</StateChip>}
                onClick={() => {
                  pullPick.number = pull.number;
                  selectEngineTab('approval');
                }}
              />
            </li>
          );
        })}
      </RowList>
      {github.commitsPerDay.length ? (
        <>
          <div
            className={styles.commits}
            role="img"
            aria-label={`Commits per day, last ${github.commitsPerDay.length} days: ${github.commitsPerDay.join(', ')}`}
          >
            {github.commitsPerDay.map((count, i) => (
              <span key={i} style={{ height: `${(count / top) * 100}%` }} title={`${count} commits`} />
            ))}
          </div>
          <Meta>{`Commits, last ${github.commitsPerDay.length} days`}</Meta>
        </>
      ) : null}
    </Panel>
  );
}
