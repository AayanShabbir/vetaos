import { Empty, Meta, Panel, StateChip } from '../../../../components/kit/kit';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import type { createRequestAdapter } from '../../../../requests/requestAdapter';
import { latest, noDataReason, useEngineData } from '../../../../requests/useEngineData';
import styles from '../EngineFleetView.module.css';
import { formatUtcStamp } from '../fleetOverview';

const readTools = (adapter: ReturnType<typeof createRequestAdapter>) => adapter.tools();

/** What the Engine knows about each tool on the Rig. Shown in the desktop app only. */
export function FleetTools() {
  const { desktop, read } = useEngineData(readTools);
  if (!desktop) return null;
  const snapshot = latest(read);
  const data = snapshot?.data ?? null;
  return (
    <Panel
      className={styles.knowledge}
      title="Tools on the Rig"
      meta={!snapshot ? 'Not known' : snapshot.state === 'live' ? 'From the Engine' : `Old copy from ${snapshot.fetched_at}`}
    >
      {data ? (
        <ul className={`${styles.serviceList} ${styles.toolList}`} aria-label="Tools on the Rig">
          {data.tools.map((tool) => (
            <li key={tool.harness}>
              <strong>{HARNESS_SPECS.find((s) => s.id === tool.harness)?.name ?? tool.harness}</strong>
              <Meta>
                {`${tool.version ?? 'version not known'} · ${tool.queued} queued · ${
                  tool.last_run_at ? `last run ${formatUtcStamp(tool.last_run_at) ?? tool.last_run_at}` : 'no run yet'
                }${tool.last_error ? ` · ${tool.last_error}` : ''}`}
              </Meta>
              {/* Not ok also covers a run the owner stopped, so it is not called a failure. */}
              <StateChip
                tone={!tool.enabled ? 'idle' : tool.last_run_ok === false ? (tool.last_error ? 'fail' : 'wait') : 'ok'}
              >
                {!tool.enabled ? 'Off' : tool.last_run_ok === false ? 'Last run did not succeed' : 'On'}
              </StateChip>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Not known" loading={!read}>
          <p>{noDataReason(read)}</p>
        </Empty>
      )}
    </Panel>
  );
}
