import { Empty, Meta, Panel, StateChip } from '../../../../components/kit/kit';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import type { createRequestAdapter } from '../../../../requests/requestAdapter';
import { noDataReason, useEngineData } from '../../../../requests/useEngineData';
import styles from '../EngineFleetView.module.css';
import { formatUtcStamp } from '../fleetOverview';

const readTools = (adapter: ReturnType<typeof createRequestAdapter>) => adapter.tools();

/** What the Engine knows about each tool on the Rig. Shown in the desktop app only. */
export function FleetTools() {
  const { desktop, read } = useEngineData(readTools);
  if (!desktop) return null;
  const data = read?.state === 'live' || read?.state === 'old' ? read.data : (read && 'last' in read ? (read.last?.data ?? null) : null);
  return (
    <Panel
      className={styles.knowledge}
      title="Tools on the Rig"
      meta={read?.state === 'old' ? `Old copy from ${read.fetched_at}` : data ? 'From the Engine' : 'Not known'}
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
              <StateChip tone={!tool.enabled ? 'idle' : tool.last_run_ok === false ? 'fail' : 'ok'}>
                {!tool.enabled ? 'Off' : tool.last_run_ok === false ? 'Last run failed' : 'On'}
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
