import { useMemo, useState } from 'react';
import { Truth } from '../../../components/deck';
import { Btn, Meta, Segments } from '../../../components/kit/kit';
import { fromBridge, shortRepo, shownPulls, verdictOf } from './deckModel';
import { Mark } from './Mark';
import { Verdicts } from './MergeLine';
import { PullDetail } from './PullDetail';
import styles from './PullReview.module.css';
import { checksByName, pullPick } from './pullStatus';
import { useGitHub } from './useGitHub';
import { sourceOf } from './useGitHubDeck';
import { usePullActs } from './usePullActs';

/** The checks of one repository's pull requests side by side, and the chosen one in full. For the side panel. */
export function PullReview({ className }: { className?: string }) {
  const github = useGitHub();
  const [chosen, setChosen] = useState(pullPick.key);
  const acts = usePullActs(github.pulls, github.bridge, github.refresh);
  const { open, list } = useMemo(() => shownPulls(github.pulls.map(fromBridge)), [github.pulls]);
  const pull = list.find((one) => one.key === chosen) ?? list[0];
  const repos = [...new Set(list.map((one) => one.repo))];
  const rows = list.filter((one) => one.repo === pull?.repo);
  const states = new Map(rows.map((one) => [one.key, checksByName(one.own?.checks ?? [])]));
  const names = [...new Set([...states.values()].flatMap((map) => [...map.keys()]))];
  const failed = github.source === 'denied' || github.source === 'unavailable';

  return (
    <section className={[styles.review, className].filter(Boolean).join(' ')} aria-label="Pull requests">
      <div className={styles.top}>
        <Meta>{failed ? 'Not known' : open ? `${list.length} open` : list.length ? 'None open · recent' : 'None open'}</Meta>
        <Truth source={sourceOf(github)} />
      </div>
      {pull ? (
        <>
          {repos.length > 1 ? (
            <Segments<string>
              ariaLabel="Repository"
              value={pull.repo}
              onSelect={(repo) => setChosen(list.find((one) => one.repo === repo)!.key)}
              options={repos.map((repo) => ({ value: repo, label: shortRepo(repo) }))}
            />
          ) : null}
          <div className={styles.gridFrame}>
            <table className={styles.grid} aria-label="Checks by pull request">
              <thead>
                <tr>
                  <th scope="col">Pull</th>
                  {names.map((name) => (
                    <th key={name} scope="col" title={name}>
                      {name}
                    </th>
                  ))}
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((one) => (
                  <tr key={one.key} data-chosen={one === pull}>
                    <th scope="row">
                      <Btn
                        variant={one === pull ? 'chosen' : 'outline'}
                        aria-pressed={one === pull}
                        aria-label={`#${one.number} ${one.title}`}
                        data-testid={`pull-pick-${one.number}`}
                        onClick={() => setChosen(one.key)}
                      >
                        #{one.number}
                      </Btn>
                    </th>
                    {names.map((name) => {
                      const state = states.get(one.key)?.get(name) ?? 'skipped';
                      return (
                        <td key={name}>
                          <Mark state={state} label={`${name} ${state}`} />
                        </td>
                      );
                    })}
                    <td>
                      <Verdicts verdict={verdictOf(one)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PullDetail pull={pull} acts={acts} />
        </>
      ) : (
        <Meta>{failed ? 'No pull request is shown.' : 'No pull requests.'}</Meta>
      )}
    </section>
  );
}
