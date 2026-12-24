import { Btn, Meta, Panel, StateChip } from '../../../../components/kit/kit';
import styles from '../EngineFleetView.module.css';
import { type ServiceReading } from '../fleetOverview';

export interface ServiceEntry {
  id: string;
  name: string;
  reading: ServiceReading;
}

export function FleetServices({
  entries,
  onRead,
}: {
  entries: readonly ServiceEntry[];
  onRead: () => void;
}) {
  return (
    <Panel
      className={styles.services}
      id="fleet-services"
      title="Services"
      meta="Existing readers only · else not checked"
      actions={
        <Btn variant="quiet" data-testid="fleet-services-read" onClick={onRead}>
          Read services
        </Btn>
      }
    >
      <ul className={styles.serviceList} aria-label="Services">
        {entries.map((entry) => (
          <li key={entry.id} className={styles.service} data-service={entry.id} data-state={entry.reading.word}>
            <div className={styles.serviceHead}>
              <strong className={styles.serviceName}>{entry.name}</strong>
              <StateChip tone={entry.reading.tone}>{entry.reading.word}</StateChip>
            </div>
            <Meta className={styles.serviceDetail}>{entry.reading.detail}</Meta>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
