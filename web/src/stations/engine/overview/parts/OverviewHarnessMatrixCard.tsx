import { Panel } from '../../../../components/deck';
import { DataTable, Meta, StateChip, type Tone } from '../../../../components/kit/kit';
import { HarnessOrb } from '../../../../components/HarnessOrb';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { HARNESS_SPECS, canonicalHarnessName } from '../../../../data/harnesses';
import { SAMPLE } from '../overviewStory';
import styles from '../EngineOverviewView.module.css';

const TONES: Record<HarnessProvenance['holoStatus'], Tone> = {
  working: 'ok',
  idle: 'idle',
  attention: 'wait',
  offline: 'idle',
};

export interface OverviewHarnessMatrixCardProps {
  allHarnesses: HarnessProvenance[];
  onSelectHarnessInFleet: (harnessId: string) => void;
}

export function OverviewHarnessMatrixCard({
  allHarnesses,
  onSelectHarnessInFleet,
}: OverviewHarnessMatrixCardProps) {
  return (
    <Panel
      id="overview-harness-matrix"
      title="Fleet health"
      source={SAMPLE}
    >
      <Meta>{`${allHarnesses.length} configured · state and load`}</Meta>
      <div className={styles.clipFirstColumn}>
        <DataTable
          label="Fleet health"
          rows={allHarnesses}
          rowKey={(h) => h.id}
          onSelect={onSelectHarnessInFleet}
          rowProps={(h) => ({ 'data-harness': h.id })}
          columns={[
            {
              key: 'name',
              label: 'Harness',
              render: (h) => {
                const spec = HARNESS_SPECS.find((item) => item.id === h.id);
                return (
                  <span className={styles.harness} title={h.locationChip}>
                    {spec ? (
                      <HarnessOrb harness={spec} status={h.holoStatus} size={16} />
                    ) : (
                      <span />
                    )}
                    <span>{canonicalHarnessName(h.name)}</span>
                  </span>
                );
              },
            },
            {
              key: 'state',
              label: 'State',
              render: (h) => <StateChip tone={TONES[h.holoStatus]}>{h.holoLabel}</StateChip>,
            },
            { key: 'load', label: 'Load', render: (h) => (h.sampleLoadPct ? `${h.sampleLoadPct}%` : '—') },
          ]}
        />
      </div>
    </Panel>
  );
}
