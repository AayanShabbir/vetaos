import { useMemo } from 'react';
import { Heatgrid, Panel } from '../../../components/deck';
import { DAY } from '../fit/fit';
import { sayDay } from '../fit/facts';
import { REGION_NAMES, REGIONS } from '../fit/regions';
import type { Fitness } from '../useFitness';
import styles from './Work.module.css';

const WEEKS = 12;
const NAMES = REGIONS.map((id) => REGION_NAMES[id]);

/** Strain of every region, week by week: where the work went, and what was left out. */
export function Weeks({ fitness }: { fitness: Fitness }) {
  const { end, ledger, source } = fitness;
  const { columns, values } = useMemo(() => {
    const weeks = Array.from({ length: WEEKS }, (_, i) => ledger.week(end - (WEEKS - 1 - i) * 7 * DAY));
    return {
      columns: weeks.map((week) => sayDay(Date.parse(week.to)).slice(4)),
      values: REGIONS.map((id) => weeks.map((week) => week.regions[id].strain)),
    };
  }, [ledger, end]);
  return (
    <Panel title="Strain by week" source={source} className={styles.weeks} data-testid="fitness-weeks">
      <Heatgrid
        kind="matrix"
        label="Each region against its own usual week"
        rows={NAMES}
        columns={columns}
        values={values}
        max={1}
        format={(value) => `${Math.round(value * 100)}%`}
      />
    </Panel>
  );
}
