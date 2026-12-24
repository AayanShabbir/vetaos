import { Meta, Panel, Row, RowList, StateChip } from '../../../components/kit/kit';
import { useStation } from '../../../shell/useStation';
import { CheckDots } from './CheckDots';
import styles from './github.module.css';
import { listedPulls, pullKey, pullPick, pullStatus } from './pullStatus';
import { useGitHub } from './useGitHub';

const SHOWN = 4;

/** Open pull requests with their checks, and the last two weeks of commits. */
export function GitHubPanel({ className }: { className?: string }) {
  const github = useGitHub();
  const { selectEngineTab } = useStation();
  const { open, list } = listedPulls(github.pulls);
  const top = Math.max(1, ...github.commitsPerDay);
  const failed = github.source === 'denied' || github.source === 'unavailable';

  return (
    <Panel
      className={className}
      aria-label="GitHub"
      title="GitHub"
      meta={
        failed
          ? github.reason
          : `${open ? `${list.length} open pull requests` : 'No open pull requests'}${github.source === 'sample' ? '' : ` · ${github.source}`}`
      }
    >
      <RowList aria-label="Pull requests">
        {list.slice(0, SHOWN).map((pull) => {
          const status = pullStatus(pull);
          return (
            <li key={pullKey(pull)}>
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
                  pullPick.key = pullKey(pull);
                  selectEngineTab('approval');
                }}
              />
            </li>
          );
        })}
      </RowList>
      {list.length > SHOWN ? <Meta>{`${list.length - SHOWN} more in Approval`}</Meta> : null}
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
