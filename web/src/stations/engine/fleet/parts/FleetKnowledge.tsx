import type { NamedAction } from '../../../../actions/namedActions';
import { Panel, type Source } from '../../../../components/deck';
import { Btn, KeyValue, Meta, StateChip } from '../../../../components/kit/kit';
import type { WorkspaceReadStatus } from '../../../../data/engineStore';
import type { Workspace } from '../../../../workspace/readContract';
import styles from '../EngineFleetView.module.css';
import { knowledgeServiceReading, knowledgeSummary } from '../fleetOverview';
import { unknown } from './harnessBits';
import { Unknown } from './rackCells';

const STATE_WORD: Record<WorkspaceReadStatus, string> = {
  idle: 'Not checked',
  loading: 'Checking',
  live: 'Live',
  cached: 'Cached',
  unavailable: 'Unavailable',
  denied: 'Denied',
};

export function FleetKnowledge({
  status,
  workspaces,
  fetchedAt,
  readAction,
}: {
  status: WorkspaceReadStatus;
  workspaces: readonly Workspace[];
  fetchedAt: string | null;
  readAction: NamedAction;
}) {
  const reading = knowledgeServiceReading(status, workspaces, fetchedAt);
  const summary = knowledgeSummary(status, workspaces, fetchedAt);
  const extra = summary.open !== null && summary.open > summary.names.length ? summary.open - summary.names.length : 0;
  const source: Source = summary.has
    ? { state: status === 'cached' ? 'stale' : 'live', asOf: fetchedAt }
    : unknown(reading.detail);

  return (
    <Panel id="fleet-knowledge" title="Knowledge" source={source}>
      <KeyValue
        rows={[
          ['Savant read', <StateChip tone={reading.tone}>{STATE_WORD[status]}</StateChip>],
          ['Snapshot', summary.stamp ?? <Unknown />],
          ['Workspaces', summary.has ? `${summary.workspaces} total · ${summary.open} open` : <Unknown />],
          ['Tasks', summary.has ? 'Not in the live read' : <Unknown />],
        ]}
      />
      {summary.names.length ? (
        <Meta className={styles.wrap}>
          Open: {summary.names.join(' · ')}
          {extra ? ` +${extra}` : ''}
        </Meta>
      ) : null}
      <div className={styles.foot}>
        <Btn data-testid="fleet-knowledge-read" action={readAction}>
          {status === 'loading' ? 'Checking' : summary.has ? 'Read again' : 'Check'}
        </Btn>
        <Meta>
          {summary.has
            ? `Snapshot time and counts come from the ${status === 'live' ? 'live' : 'last'} Savant read.`
            : 'Press Check to run the existing Savant read.'}
        </Meta>
      </div>
    </Panel>
  );
}
