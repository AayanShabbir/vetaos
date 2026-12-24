import { Segments, TaskCard } from '../../../../components/kit/kit';
import { type FleetSimState } from '../../../../data/engineMapStore';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import { canonicalHarnessName } from '../../../../data/harnesses';
import styles from '../EngineFleetView.module.css';
import { HarnessMark, statusTone, statusWord } from './harnessBits';

const SIM_STATES = (
  [
    ['idle', 'Idle'],
    ['listening', 'Listening'],
    ['thinking', 'Thinking'],
    ['tool-use', 'Tool-Use'],
    ['focused', 'Focused'],
  ] as const
).map(([value, label]) => ({ value, label, attrs: { 'data-fleet-sim-state': value } as const }));

export interface FleetCardsGridProps {
  harnesses: HarnessProvenance[];
  selectedHarnessId: string;
  simState: FleetSimState;
  hidden: boolean;
  onSimStateChange: (state: FleetSimState) => void;
  onSelectHarness: (id: string) => void;
}

export function FleetCardsGrid({
  harnesses,
  selectedHarnessId,
  simState,
  hidden,
  onSimStateChange,
  onSelectHarness,
}: FleetCardsGridProps) {
  return (
    <>
      <div id="fleet-cards-controls" className={styles.sort} hidden={hidden}>
        <Segments label="Orb" ariaLabel="Preview orb state" options={SIM_STATES} value={simState} onSelect={onSimStateChange} />
      </div>
      <div
        id="fleet-grid"
        className={styles.cards}
        role="listbox"
        aria-label="Harness fleet cards"
        hidden={hidden}
      >
        {harnesses.map((h) => (
          <TaskCard
            key={h.id}
            className={`v4-fleet-card ${styles.card}`}
            role="option"
            data-fleet-harness={h.id}
            data-harness={h.id}
            data-role={h.roleClass}
            aria-selected={h.id === selectedHarnessId}
            selected={h.id === selectedHarnessId}
            onClick={() => onSelectHarness(h.id)}
            who={
              <span className={styles.who}>
                <span className={`v4-fleet-orb-ring ${styles.orbRing}`} data-sim-state={simState}>
                  <HarnessMark harness={h} />
                </span>
                {canonicalHarnessName(h.name)}
              </span>
            }
            title={h.sampleTask || '—'}
            state={statusWord(h)}
            tone={statusTone(h)}
            trailing={`${h.sampleContextPct || '—'} · ${h.sampleLatency || '—'}`}
          />
        ))}
      </div>
    </>
  );
}
