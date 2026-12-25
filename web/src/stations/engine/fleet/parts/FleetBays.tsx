import { HARNESS_SPECS } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { RACK_DAYS } from '../fleetRackSample';
import { Unknown } from './rackCells';

const COLUMNS = ['Tool', `Runs, ${RACK_DAYS} days`, 'Limit burn', 'Median', 'Cost', 'Queue'];

/** The rack without a reading: a dark bay for each tool of the roster, and what would stand in it. */
export function FleetBays() {
  return (
    <div className={styles.bays} data-part="bays" aria-hidden="true">
      <div className={styles.bayHead}>
        {COLUMNS.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      {HARNESS_SPECS.map((spec) => (
        <div key={spec.id} className={styles.bay}>
          <span className={styles.bayName}>{spec.name}</span>
          <span className={styles.bayDays} />
          {COLUMNS.slice(2).map((label) => (
            <Unknown key={label} />
          ))}
        </div>
      ))}
    </div>
  );
}
