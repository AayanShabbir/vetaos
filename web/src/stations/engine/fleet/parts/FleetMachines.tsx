import { Meta, Panel, StateChip } from '../../../../components/kit/kit';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import { useMacStatus } from '../../shared/useMacStatus';
import styles from '../EngineFleetView.module.css';
import { harnessesOnMachine, MACHINE_FACTS } from '../fleetOverview';
import { statusTone } from './harnessBits';

export function FleetMachines({ harnesses }: { harnesses: readonly HarnessProvenance[] }) {
  const mac = useMacStatus();
  return (
    <div className={styles.machines} aria-label="Machines">
      {MACHINE_FACTS.map((machine) => {
        const on = harnessesOnMachine(harnesses, machine.id);
        return (
          <Panel
            key={machine.id}
            className={styles.machine}
            data-machine={machine.id}
            title={machine.id}
            meta={`${machine.role} · ${on.length} harnesses`}
          >
            <dl className={styles.machineFacts}>
              <dt>Known</dt>
              <dd>{machine.id === 'Mac' && mac ? mac : machine.known}</dd>
              <dt>Services</dt>
              <dd>{machine.services}</dd>
            </dl>
            {machine.note ? <Meta>{machine.note}</Meta> : null}
            <div className={styles.machineHarnesses} aria-label={`Harnesses on ${machine.id}`}>
              {on.map((h) => (
                <StateChip key={h.id} tone={statusTone(h)} boxed>
                  {canonicalHarnessName(h.name)}
                </StateChip>
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
