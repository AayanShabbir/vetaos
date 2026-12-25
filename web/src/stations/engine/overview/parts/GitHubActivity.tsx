import { useMemo, useState } from 'react';
import { Panel, type Source } from '../../../../components/deck';
import { Verdict } from '../../../../components/deck/Frame';
import { Meta, Row, RowList, StateChip } from '../../../../components/kit/kit';
import { CheckDots } from '../../github/CheckDots';
import { GITHUB_COMMITS_YEAR } from '../../github/githubSample';
import { PullSlide } from '../../github/PullSlide';
import { listedPulls, pullKey, pullPick, pullStatus } from '../../github/pullStatus';
import type { useGitHub } from '../../github/useGitHub';
import { HISTORY_DAYS, historyDate } from '../overviewSample';
import { SAMPLE } from '../overviewStory';
import heat from './TokenHeatmap.module.css';
import styles from './GitHubActivity.module.css';

/** A year of commits in the token heatmap style, plus open pull requests and their details. */
export function GitHubActivity({ github }: { github: ReturnType<typeof useGitHub> }) {
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const { open, list } = listedPulls(github.pulls);
  const failed = github.source === 'denied' || github.source === 'unavailable';
  const sample = github.source === 'sample';

  const days = useMemo(() => GITHUB_COMMITS_YEAR.slice(0, HISTORY_DAYS), []);
  const top = Math.max(1, ...days);
  const levels = days.map((value) => (value ? Math.ceil((value / top) * 4) : 0));
  const months = Array.from({ length: Math.ceil(HISTORY_DAYS / 7) }, (_, week) =>
    week > 0 &&
    historyDate(Math.min((week - 1) * 7 + 6, HISTORY_DAYS - 1)).month !==
      historyDate(Math.min(week * 7 + 6, HISTORY_DAYS - 1)).month
      ? historyDate(Math.min(week * 7 + 6, HISTORY_DAYS - 1)).month
      : '',
  );

  const source: Source =
    github.source === 'sample'
      ? SAMPLE
      : github.source === 'live' || github.source === 'cached'
        ? { state: github.source === 'live' ? 'live' : 'stale', asOf: github.fetchedAt }
        : { state: 'unknown', asOf: null, reason: 'reason' in github ? github.reason : undefined };

  return (
    <>
      <Panel
        title="GitHub"
        source={source}
      >
        {failed ? null : <Meta>{open ? `${list.length} open pull requests` : 'No open pull requests'}</Meta>}
        {sample ? (
          <div className={styles.yearBlock}>
            <Meta>Commits per day · Sample year</Meta>
            <div className={heat.year}>
              <div
                className={heat.grid}
                role="img"
                aria-label={`Sample commits per day, last ${HISTORY_DAYS} days: ${days.join(', ')}`}
              >
                {levels.map((level, index) => (
                  <span
                    key={index}
                    className={heat.cell}
                    data-level={level}
                    title={`${historyDate(index).label} · ${days[index]} commits (sample)`}
                  />
                ))}
              </div>
              <div className={heat.months} aria-hidden="true">
                {months.map((month, week) => (
                  <span key={week}>{month}</span>
                ))}
              </div>
            </div>
          </div>
        ) : null}
        {!sample && !failed && github.commitsPerDay.length ? (
          <>
            <div
              className={styles.commitBars}
              role="img"
              aria-label={`Commits per day, last ${github.commitsPerDay.length} days: ${github.commitsPerDay.join(', ')}`}
            >
              {github.commitsPerDay.map((count, index) => {
                const max = Math.max(1, ...github.commitsPerDay);
                return <span key={index} style={{ height: `${(count / max) * 100}%` }} title={`${count} commits`} />;
              })}
            </div>
            <Meta>{`Commits, last ${github.commitsPerDay.length} days`}</Meta>
          </>
        ) : null}
        <RowList aria-label="Open pull requests">
          {list.map((pull) => {
            const pullState = pullStatus(pull);
            return (
              <li key={pullKey(pull)}>
                <Row
                  data-testid={`overview-pull-${pull.number}`}
                  title={`#${pull.number} ${pull.title}`}
                  meta={
                    <span className={styles.githubMeta}>
                      <CheckDots checks={pull.checks} />
                      {pull.behind ? `${pull.behind} behind` : pull.branch}
                    </span>
                  }
                  trailing={
                    // Running checks wait for nobody, so they are not amber.
                    pullState.label === 'Running' ? (
                      <Verdict signal={{ tone: 'run', word: 'Running' }} />
                    ) : (
                      <StateChip tone={pullState.tone}>{pullState.label}</StateChip>
                    )
                  }
                  onClick={() => {
                    pullPick.key = pullKey(pull);
                    setChosenKey(pullKey(pull));
                  }}
                />
                <div className={styles.pullDetail}>
                    <Meta>{`${pull.branch} → ${pull.base} · ${pull.checks.map((check) => `${check.name} ${check.state}`).join(' · ') || 'No checks'}`}</Meta>
                    <ul aria-label={`Files in pull request ${pull.number}`}>
                      {pull.files.map((file) => (
                        <li key={file.path}>
                          <span>{file.path}</span>
                          <span className={styles.added}>{`+${file.additions}`}</span>
                          <span className={styles.removed}>{`−${file.deletions}`}</span>
                        </li>
                      ))}
                    </ul>
                </div>
              </li>
            );
          })}
        </RowList>
        {failed ? <Meta>No pull request is shown.</Meta> : null}
      </Panel>

      <PullSlide chosenKey={chosenKey} onClose={() => setChosenKey(null)} />
    </>
  );
}
