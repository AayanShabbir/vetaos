import { REGION_NAMES, REGIONS } from '../fit/regions';
import type { Fitness } from '../useFitness';
import styles from './Work.module.css';

/** The region of the whole screen, for the tabs that have no body to press. */
export function RegionChoice({ fitness }: { fitness: Fitness }) {
  return (
    <select
      className={styles.choice}
      aria-label="Region"
      value={fitness.region}
      onChange={(event) => fitness.actions.region.run(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        event.currentTarget.blur();
      }}
    >
      {REGIONS.map((id) => (
        <option key={id} value={id}>
          {REGION_NAMES[id]}
        </option>
      ))}
    </select>
  );
}
