import { HarnessOrb } from '../../../../components/HarnessOrb';
import { HARNESS_SAMPLE } from '../../overview/overviewSample';
import { DataTable, Empty, KeyValue, Panel, StateChip, type Column } from '../../../../components/kit/kit';
import { HARNESS_SPECS, type HarnessSpec } from '../../../../data/harnesses';
import { resolveHarness, useEngineMap, type HarnessOverride } from '../../../../data/engineMapStore';
import { HARNESS_PROVENANCE, RIG_SNAPSHOT } from '../../../../data/engine';
import { HARNESS_TOTAL_COUNT } from '../../../../data/engineProvenance';
import styles from '../EngineSystemView.module.css';

export function SystemRigCard() {
  return (
    <Panel id="system-rig" className={styles.panel} title="Rig">
      <div id="system-rig-details" className={styles.stack}>
        <KeyValue
          rows={[
            ['Host', RIG_SNAPSHOT.host],
            ['Operating system', RIG_SNAPSHOT.os],
            ['Graphics', RIG_SNAPSHOT.gpu],
            ['Uptime', RIG_SNAPSHOT.uptime],
            ['Network link', RIG_SNAPSHOT.link],
          ]}
        />
      </div>
    </Panel>
  );
}

export function SystemLoadCard() {
  return (
    <Panel id="system-load" className={styles.load} title="Load · last 24 h">
      <Empty title={RIG_SNAPSHOT.load}>
        <p>CPU, GPU and memory load are not measured yet, so no line is drawn.</p>
      </Empty>
    </Panel>
  );
}

function runtimeColumns(overrides: Record<string, HarnessOverride>): Column<HarnessSpec>[] {
  const harness = (id: string) =>
    HARNESS_PROVENANCE.some((item) => item.id === id) ? resolveHarness(id, overrides) : null;
  return [
    {
      key: 'name',
      label: 'Harness',
      render: (spec) => (
        <span className={styles.who}>
          <HarnessOrb harness={spec} status={harness(spec.id)?.holoStatus ?? spec.holoStatus} size={16} />
          {spec.name}
        </span>
      ),
    },
    { key: 'model', label: 'Runtime', render: (spec) => spec.model || 'Unavailable' },
    { key: 'location', label: 'Location', render: (spec) => HARNESS_SAMPLE[spec.id]?.machine ?? '\u2014' },
    {
      key: 'status',
      label: 'Status',
      render: (spec) => {
        const word = harness(spec.id)?.holoLabel || 'Idle';
        return (
          <StateChip tone={word === 'Working' ? 'ok' : word === 'Attention' ? 'wait' : 'idle'}>{word}</StateChip>
        );
      },
    },
    { key: 'heartbeat', label: 'Heartbeat', render: (spec) => harness(spec.id)?.sampleHeartbeat || '—' },
    { key: 'p50', label: 'p50', render: (spec) => harness(spec.id)?.sampleLatency || '—' },
  ];
}

export function SystemRuntimesCard() {
  const { overrides } = useEngineMap();
  return (
    <Panel id="system-runtimes" className={styles.panel} title="Runtimes" meta={`${HARNESS_TOTAL_COUNT} harnesses`}>
      <div id="system-runtime-rows">
        <DataTable label="Harness runtimes" columns={runtimeColumns(overrides)} rows={HARNESS_SPECS} rowKey={(spec) => spec.id} />
      </div>
    </Panel>
  );
}
