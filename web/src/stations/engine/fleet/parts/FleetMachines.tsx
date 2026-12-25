import { Panel } from '../../../../components/deck';
import { Meta, StateChip } from '../../../../components/kit/kit';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import { useMacStatus } from '../../shared/useMacStatus';
import styles from '../EngineFleetView.module.css';
import { harnessesOnMachine, MACHINE_FACTS } from '../fleetOverview';
import { statusTone, unknown } from './harnessBits';

/** Where the tools run: one line for each machine. */
export function FleetMachines({ harnesses }: { harnesses: readonly HarnessProvenance[] }) {
  const mac = useMacStatus();
  return (
    <Panel
      id="fleet-machines"
      title="Machines"
      source={unknown(
        mac
          ? 'Only this Mac was read. The rest is the checked-in list, and the tool states are samples.'
          : 'No machine was read. Roles and services are the checked-in list, and the tool states are samples.',
      )}
    >
      <ul className={styles.machines} aria-label="Machines">
        {MACHINE_FACTS.map((machine) => (
          <li key={machine.id} className={styles.machine} data-machine={machine.id}>
            <strong>{machine.id}</strong>
            <span className={styles.stack}>
              <span>{machine.role}</span>
              <Meta>{machine.id === 'Mac' && mac ? mac : machine.known}</Meta>
              {machine.note ? <Meta>{machine.note}</Meta> : null}
            </span>
            <span className={styles.stack}>
              <span className={styles.chips}>
                {harnessesOnMachine(harnesses, machine.id).map((h) => (
                  <StateChip key={h.id} tone={statusTone(h)} boxed>
                    {canonicalHarnessName(h.name)}
                  </StateChip>
                ))}
              </span>
              <Meta>{machine.services}</Meta>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
