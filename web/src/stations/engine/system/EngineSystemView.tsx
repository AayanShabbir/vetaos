import { useState } from 'react';
import { Segments } from '../../../components/kit/kit';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useWide } from '../shared/useWide';
import { ConfigFiles } from './ConfigFiles';
import {
  SystemAccessCard,
  SystemAppearanceCard,
  SystemDefaultsCard,
  SystemHarnessRolesCard,
  SystemIntegrationsCard,
  SystemLimitsCard,
  SystemMachineCard,
} from './SystemCards';
import { MACHINE_INFO, MACHINE_OPTIONS, type MachineId } from './systemData';
import styles from './EngineSystemView.module.css';

export function EngineSystemView() {
  const [machine, setMachine] = useState<MachineId>('rig');
  const wide = useWide();
  const machineName = MACHINE_INFO[machine].label;
  return (
    <>
      <EnginePageHeading
        title="System"
        facts={`${machineName} machine · Local snapshot · Example data`}
        sources={[
          {
            id: 'system',
            name: 'System settings',
            tone: 'idle',
            state: 'Local snapshot',
            detail:
              'Machine facts are checked in. No live reader is wired, so link, health and keys say Not checked or Not reported.',
          },
        ]}
        actions={<Segments label="Machine" ariaLabel="Machine" value={machine} onSelect={setMachine} options={MACHINE_OPTIONS} />}
      />
      <div className={styles.body} data-columns={wide ? 3 : 2}>
        {wide ? (
          <>
            <div className={styles.column}>
              <SystemMachineCard machine={machine} />
              <SystemHarnessRolesCard machine={machine} />
            </div>
            <div className={styles.column}>
              <SystemLimitsCard machine={machine} />
              <SystemAccessCard machine={machine} />
              <SystemIntegrationsCard machine={machine} />
            </div>
            <div className={styles.column}>
              <SystemDefaultsCard key={machine} machine={machine} />
              <SystemAppearanceCard />
            </div>
            <ConfigFiles />
          </>
        ) : (
          <>
            <div className={styles.column}>
              <SystemMachineCard machine={machine} />
              <SystemHarnessRolesCard machine={machine} />
              <SystemAppearanceCard />
            </div>
            <div className={styles.column}>
              <SystemLimitsCard machine={machine} />
              <SystemAccessCard machine={machine} />
              <SystemIntegrationsCard machine={machine} />
              <SystemDefaultsCard key={machine} machine={machine} />
            </div>
          </>
        )}
      </div>
    </>
  );
}
