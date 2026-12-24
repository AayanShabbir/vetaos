import { HarnessOrb } from '../../../../components/HarnessOrb';
import { HARNESS_SAMPLE, tokensFor } from '../../overview/overviewSample';
import { DataTable, hueProps, KeyValue, Meta, Panel, StateChip, type Column } from '../../../../components/kit/kit';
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
    <Panel id="system-load" className={styles.panel} title="Load · last 24 h" meta={RIG_SNAPSHOT.load}>
      <Meta>CPU, GPU and memory load are not measured yet, so no line is drawn.</Meta>
    </Panel>
  );
}

const DAYS = 14;

/** Where the work ran: the same example token days as the Overview, added up per machine. */
export function SystemOutputCard() {
  const rows = (['Mac', 'Rig', 'Cloud'] as const).map((machine) => ({
    machine,
    harnesses: Object.entries(HARNESS_SAMPLE)
      .filter(([, facts]) => facts.machine === machine)
      .map(([id]) => ({ id, days: tokensFor(id) })),
  }));
  const day = (harnesses: { days: number[] }[], i: number) => harnesses.reduce((sum, h) => sum + (h.days[i] ?? 0), 0);
  const peak = Math.max(1, ...rows.flatMap((row) => Array.from({ length: DAYS }, (_, i) => day(row.harnesses, i))));
  return (
    <Panel id="system-output" className={styles.output} title="Output by machine · 14 days" meta="Thousand tokens a day, one scale">
      {rows.map((row) => (
        <div key={row.machine} className={styles.machine}>
          <span>
            {row.machine}
            <Meta>{row.harnesses.reduce((sum, h) => sum + h.days.reduce((a, b) => a + b, 0), 0)}k</Meta>
          </span>
          <div className={styles.columns} role="img" aria-label={`Demo tokens a day on ${row.machine}`}>
            {Array.from({ length: DAYS }, (_, i) => (
              <div key={i} className={styles.column}>
                {row.harnesses.map((h) => {
                  const hue = hueProps(h.id);
                  return (
                    <span
                      {...hue}
                      key={h.id}
                      className={`${hue.className} ${styles.slice}`}
                      style={{ height: `${((h.days[i] ?? 0) / peak) * 100}%` }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className={styles.keys}>
        {rows.flatMap((row) =>
          row.harnesses.map((h) => {
            const hue = hueProps(h.id);
            return (
              <span key={h.id} {...hue} className={`${hue.className} ${styles.keyName}`}>
                {HARNESS_SPECS.find((spec) => spec.id === h.id)?.name ?? h.id}
              </span>
            );
          }),
        )}
      </div>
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
