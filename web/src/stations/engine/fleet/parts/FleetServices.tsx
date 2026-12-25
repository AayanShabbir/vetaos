import type { NamedAction } from '../../../../actions/namedActions';
import { Panel, type Source } from '../../../../components/deck';
import { Btn, Meta, StateChip } from '../../../../components/kit/kit';
import styles from '../EngineFleetView.module.css';
import { type ServiceReading } from '../fleetOverview';

export interface ServiceEntry {
  id: string;
  name: string;
  reading: ServiceReading;
}

export function FleetServices({
  entries,
  source,
  readAction,
}: {
  entries: readonly ServiceEntry[];
  source: Source;
  readAction: NamedAction;
}) {
  return (
    <Panel id="fleet-services" title="Services" source={source}>
      <ul className={styles.services} aria-label="Services">
        {entries.map((entry) => (
          <li key={entry.id} data-service={entry.id} data-state={entry.reading.word}>
            <strong>{entry.name}</strong>
            <Meta className={styles.wrap}>{entry.reading.detail}</Meta>
            <StateChip tone={entry.reading.tone}>{entry.reading.word}</StateChip>
          </li>
        ))}
      </ul>
      <div className={styles.foot}>
        <Btn data-testid="fleet-services-read" action={readAction}>
          Read services
        </Btn>
      </div>
    </Panel>
  );
}
