import { useMemo, useState, type ReactNode } from 'react';
import {
  Btn,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  SectionTitle,
  SlideIn,
  StateChip,
} from '../../../../components/kit/kit';
import { useStation } from '../../../../shell/useStation';
import { CheckDots } from '../../github/CheckDots';
import { GITHUB_COMMITS_YEAR } from '../../github/githubSample';
import { checksByName, isTestFile, listedPulls, pullKey, pullPick, pullStatus } from '../../github/pullStatus';
import { treemap } from '../../github/treemap';
import type { useGitHub } from '../../github/useGitHub';
import { HISTORY_DAYS, historyDate } from '../overviewSample';
import heat from './TokenHeatmap.module.css';
import styles from '../TaskFirst.module.css';

const churn = (file: { additions: number; deletions: number }) => Math.max(1, file.additions + file.deletions);

/** A year of commits in the token heatmap style, plus open pull requests and their details. */
export function GitHubActivity({
  github,
  switcher,
  className,
}: {
  github: ReturnType<typeof useGitHub>;
  switcher?: ReactNode;
  className?: string;
}) {
  const { selectEngineTab } = useStation();
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const { open, list } = listedPulls(github.pulls);
  const chosen = github.pulls.find((pull) => pullKey(pull) === chosenKey) ?? null;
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

  const status = chosen ? pullStatus(chosen) : null;
  const chosenFiles = chosen ? [...chosen.files].sort((a, b) => churn(b) - churn(a)) : [];
  const tiles = treemap(chosenFiles.slice(0, 12), churn);
  const checks = chosen ? [...checksByName(chosen.checks)] : [];

  return (
    <>
      <Panel
        className={className}
        aria-label="GitHub"
        title="GitHub"
        actions={switcher}
        meta={
          failed
            ? github.reason
            : `${open ? `${list.length} open pull requests` : 'No open pull requests'}${sample ? '' : ` · ${github.source}`}`
        }
      >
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
                  trailing={<StateChip tone={pullState.tone}>{pullState.label}</StateChip>}
                  onClick={() => setChosenKey(pullKey(pull))}
                />
              </li>
            );
          })}
        </RowList>
        {failed ? <Meta>No pull request is shown.</Meta> : null}
      </Panel>

      <SlideIn
        open={Boolean(chosen)}
        onClose={() => setChosenKey(null)}
        aria-label="Pull request detail"
        data-testid="overview-pull-detail"
        title={chosen ? `#${chosen.number} ${chosen.title}` : 'Pull request'}
        meta={chosen ? `${chosen.repo} · ${chosen.branch} → ${chosen.base}` : undefined}
      >
        {chosen && status ? (
          <>
            <div className={styles.detailRow}>
              <StateChip tone={status.tone}>{status.label}</StateChip>
              <CheckDots checks={chosen.checks} />
            </div>
            <KeyValue
              rows={[
                ['Repository', chosen.repo],
                ['Branch', `${chosen.branch} → ${chosen.base}`],
                ['Review', chosen.review],
                ['Behind', chosen.behind === null ? '—' : `${chosen.behind} commits`],
                ['Files', `${chosen.files.length} · ${chosen.files.filter((f) => isTestFile(f.path)).length} test files`],
                ['Updated', chosen.updatedAt.slice(0, 10)],
              ]}
            />
            <SectionTitle>Checks</SectionTitle>
            <ul className={styles.checkList} aria-label="Checks">
              {checks.map(([name, state]) => (
                <li key={name} className={styles.checkRow}>
                  <span>{name}</span>
                  <Meta>{state}</Meta>
                </li>
              ))}
            </ul>
            <SectionTitle>Files changed</SectionTitle>
            <ul className={styles.pullMap} aria-label={`Files changed in #${chosen.number}`}>
              {tiles.map(({ item, x, y, w, h }) => (
                <li
                  key={item.path}
                  data-test={isTestFile(item.path)}
                  style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
                  title={`${item.path} · +${item.additions} −${item.deletions}`}
                >
                  <b>{item.path.split('/').pop()}</b>
                  <small>
                    +{item.additions} −{item.deletions}
                  </small>
                </li>
              ))}
            </ul>
            <div className={styles.detailActions}>
              <Btn
                variant="chosen"
                data-testid="overview-pull-open"
                onClick={() => {
                  pullPick.key = pullKey(chosen);
                  setChosenKey(null);
                  selectEngineTab('approval');
                }}
              >
                Open in Approval
              </Btn>
            </div>
          </>
        ) : null}
      </SlideIn>
    </>
  );
}
