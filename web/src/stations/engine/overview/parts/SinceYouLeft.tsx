import { BigNumber, Panel } from '../../../../components/deck';
import { Meta, StateChip } from '../../../../components/kit/kit';
import { clockText, endedSince, HOUR, type DeckRun } from '../overviewRuns';
import type { OverviewRuns } from '../useOverviewRuns';
import { toolName } from '../toolNames';
import { HalfHours } from './HalfHours';
import styles from './SinceYouLeft.module.css';

const HOURS = 6;
const SHOWN = 2;

export function SinceYouLeft({ read, runs }: { read: OverviewRuns; runs: readonly DeckRun[] | null }) {
  const { source, now, zone } = read;
  const ended = runs ? endedSince(runs, now - HOURS * HOUR, now, HOURS * 2) : null;
  return (
    <Panel title="Since you left" source={source} className={styles.panel}>
      <div className={styles.numbers}>
        <BigNumber label="done" value={ended?.done ?? null} />
        <BigNumber label="broke" value={ended?.broken.length ?? null} />
      </div>
      {ended ? (
        <>
          <HalfHours bins={ended.bins} zone={zone} edge={read.edge} />
          {ended.broken.length ? (
            <ul className={styles.broken} aria-label="Runs that broke">
              {ended.broken.slice(0, SHOWN).map((run) => (
                <li key={run.id} title={run.tool ? toolName(run.tool) : undefined}>
                  <StateChip tone="fail">broke</StateChip> {run.title}{' '}
                  <Meta>{clockText(run.end!, zone)}</Meta>
                </li>
              ))}
              {ended.broken.length > SHOWN ? (
                <li>
                  <Meta>{`and ${ended.broken.length - SHOWN} more`}</Meta>
                </li>
              ) : null}
            </ul>
          ) : null}
        </>
      ) : null}
      <Meta>When you left is not recorded</Meta>
    </Panel>
  );
}
