import { Btn, KeyValue, Meta, Panel, StateChip } from '../../../../components/kit/kit';
import type { WorkspaceReadStatus } from '../../../../data/engineStore';
import type { Workspace } from '../../../../workspace/readContract';
import styles from '../EngineFleetView.module.css';
import { knowledgeServiceReading, knowledgeSummary } from '../fleetOverview';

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
  onRead,
}: {
  status: WorkspaceReadStatus;
  workspaces: readonly Workspace[];
  fetchedAt: string | null;
  onRead: () => void;
}) {
  const reading = knowledgeServiceReading(status, workspaces, fetchedAt);
  const summary = knowledgeSummary(status, workspaces, fetchedAt);
  const extra = summary.open !== null && summary.open > summary.names.length ? summary.open - summary.names.length : 0;

  return (
    <Panel
      className={styles.knowledge}
      id="fleet-knowledge"
      title="Knowledge"
      meta="Savant workspace read"
      actions={
        <div className={styles.knowledgeActions}>
          <StateChip tone={reading.tone}>{STATE_WORD[status]}</StateChip>
          <Btn variant="quiet" data-testid="fleet-knowledge-read" onClick={onRead}>
            {status === 'loading' ? 'Checking' : summary.has ? 'Read again' : 'Check'}
          </Btn>
        </div>
      }
    >
      <KeyValue
        rows={[
          ['Snapshot', summary.stamp ?? '—'],
          [
            'Workspaces',
            summary.has ? `${summary.workspaces} total · ${summary.open} open` : '—',
          ],
          ['Tasks', summary.has ? 'Not in the live read' : '—'],
        ]}
      />
      {summary.names.length ? (
        <Meta className={styles.knowledgeNames}>
          Open: {summary.names.join(' · ')}
          {extra ? ` +${extra}` : ''}
        </Meta>
      ) : null}
      <Meta className={styles.knowledgeNote}>
        {summary.has
          ? 'Snapshot time and counts come from the live Savant read.'
          : 'Press Check to run the existing Savant read.'}
      </Meta>
    </Panel>
  );
}
