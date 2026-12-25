import { useMemo } from 'react';
import { Heatgrid, Ladder, Panel, type Source } from '../../../components/deck';
import { Meta } from '../../../components/kit/kit';
import { ageOf, isStale, type VaultIndex } from '../vault';
import styles from './parts.module.css';

const MONTHS = 12;
const DAYS = 61;

/** Two views of the topics for a wide window: how much is in each, and when it was last looked at. */
export function TopicPanel({
  index,
  source,
  limit,
}: {
  index: VaultIndex;
  source: Source;
  limit: number;
}) {
  const { today } = index.vault;
  const rows = useMemo(
    () =>
      index.topics.map(({ name, notes }) => ({
        id: name,
        label: name,
        value: notes.length,
        // A topic without one check date is not a topic with nothing to check.
        pair: notes.some((note) => ageOf(note, today) !== null)
          ? notes.filter((note) => isStale(note, today, limit)).length
          : null,
      })),
    [index, today, limit],
  );
  const grid = useMemo(() => {
    const columns = Array.from({ length: MONTHS }, (_, i) => `${(MONTHS - 1 - i) * 2}`);
    const values = index.topics.map(({ notes }) => {
      const line = Array.from({ length: MONTHS }, () => 0);
      for (const note of notes) {
        const age = ageOf(note, today);
        if (age !== null)
          line[MONTHS - 1 - Math.min(MONTHS - 1, Math.max(0, Math.floor(age / DAYS)))]! += 1;
      }
      return line;
    });
    return { rows: index.topics.map(({ name }) => name), columns, values };
  }, [index, today]);
  return (
    <Panel title="Topics" source={source} className={styles.natural}>
      <Ladder label="Notes by topic" names={['notes', 'to check']} rows={rows} />
      <Heatgrid
        kind="matrix"
        label="Notes by months since their last check"
        unit="notes"
        {...grid}
      />
      {index.undated ? (
        <Meta>{index.undated.toLocaleString('en-US')} without a check date, not in the grid</Meta>
      ) : null}
    </Panel>
  );
}
