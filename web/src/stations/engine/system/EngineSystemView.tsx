import { useState } from 'react';
import { Segments } from '../../../components/kit/kit';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useWide } from '../shared/useWide';
import { ConfigFiles, FILES, type FileId } from './ConfigFiles';
import { StopEverything } from './StopEverything';
import {
  REFERENCES,
  SystemAccessCard,
  SystemAppearanceCard,
  SystemHarnessRolesCard,
  SystemIntegrationsCard,
  SystemMachineCard,
  useShowReference,
  type ReferenceId,
} from './SystemCards';
import { MACHINE_INFO, MACHINE_OPTIONS, type MachineId } from './systemData';
import { SystemHero } from './SystemHero';
import { SystemDefaultsCard, SystemLimitsCard } from './SystemLimits';
import { useStopEverything } from './useStopEverything';
import styles from './EngineSystemView.module.css';

/** Where there is no room for everything, what is looked up now and then shares one place. */
function Reference({ machine }: { machine: MachineId }) {
  const [shown, setShown] = useState<ReferenceId>('link');
  const [file, setFile] = useState<FileId>('roles');
  useShowReference(setShown);
  return (
    <div className={styles.reference}>
      <div className={styles.tabs}>
        <Segments
          kind="tab"
          ariaLabel="Reference"
          value={shown}
          onSelect={setShown}
          options={REFERENCES.map((item) => ({ value: item.id, label: item.label, id: `system-show-${item.id}` }))}
        />
        {shown === 'files' ? (
          <Segments
            ariaLabel="Config file"
            value={file}
            onSelect={setFile}
            options={FILES.map((item) => ({ value: item.id, label: item.path.split('/').pop() ?? item.path }))}
          />
        ) : null}
      </div>
      <SystemMachineCard machine={machine} hidden={shown !== 'link'} />
      <SystemHarnessRolesCard machine={machine} hidden={shown !== 'roles'} />
      <SystemIntegrationsCard machine={machine} hidden={shown !== 'hooks'} />
      <SystemAppearanceCard hidden={shown !== 'appearance'} />
      {shown === 'files' ? <ConfigFiles id={file} /> : null}
    </div>
  );
}

export function EngineSystemView() {
  const [machine, setMachine] = useState<MachineId>('rig');
  const wide = useWide();
  const stop = useStopEverything();
  const machineName = MACHINE_INFO[machine].label;
  const act = (
    <>
      <StopEverything stop={stop} />
      <SystemDefaultsCard key={machine} machine={machine} />
      <SystemLimitsCard machine={machine} taken={stop.working} more={stop.more} />
      <SystemAccessCard machine={machine} />
    </>
  );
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
            <div className={styles.main}>
              <SystemHero machine={machine} className={styles.hero} />
              <div className={styles.under}>
                <SystemMachineCard machine={machine} />
                <SystemIntegrationsCard machine={machine} />
              </div>
            </div>
            <div className={styles.column}>
              {act}
              <SystemAppearanceCard />
            </div>
            <div className={styles.column}>
              <SystemHarnessRolesCard machine={machine} />
              <ConfigFiles id="roles" className={styles.rest} />
              <ConfigFiles id="repo" className={styles.rest} />
              <ConfigFiles id="compose" className={styles.rest} />
            </div>
          </>
        ) : (
          <>
            <div className={styles.main}>
              <SystemHero machine={machine} className={styles.hero} />
              <Reference machine={machine} />
            </div>
            <div className={styles.column}>{act}</div>
          </>
        )}
      </div>
    </>
  );
}
