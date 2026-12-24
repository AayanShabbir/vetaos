import { RIG_SNAPSHOT } from '../../../data/engine';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { SystemOpticsCard, SystemSecurityCard, SystemStorageCard } from './parts/SystemOpticsCard';
import { SystemLoadCard, SystemOutputCard, SystemRigCard, SystemRuntimesCard } from './parts/SystemRigCard';
import { ServiceWall } from './parts/ServiceWall';
import styles from './EngineSystemView.module.css';

export function EngineSystemView() {
  return (
    <>
      <EnginePageHeading
        title="System"
        facts={`${RIG_SNAPSHOT.host} · Local snapshot · Example data`}
        sources={[
          {
            id: 'system',
            name: 'System snapshot',
            tone: 'idle',
            state: 'Local snapshot',
            detail: 'A fixed sample. Nothing is read from the rig.',
          },
        ]}
      />
      <div className={styles.body}>
        <div className={styles.side}>
          <SystemRigCard />
          <SystemOpticsCard />
          <SystemSecurityCard />
          <SystemStorageCard />
        </div>
        <div className={styles.main}>
          <ServiceWall />
          <SystemRuntimesCard />
          <SystemOutputCard />
          <SystemLoadCard />
        </div>
      </div>
    </>
  );
}
