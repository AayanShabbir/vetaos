import { Panel, StateChip, type Tone } from '../../../../components/kit/kit';
import { type HarnessProvenance } from '../../../../data/engineProvenance';
import styles from '../EngineFleetView.module.css';

export function FleetPostureStrip({ allHarnesses }: { allHarnesses: HarnessProvenance[] }) {
  const roster = allHarnesses.filter((h) => h.cluster !== 'unavailable');
  const status = (word: string) => roster.filter((h) => h.holoStatus === word).length;
  const gate = (word: string) =>
    roster.filter((h) => String(h.gateState || '').toUpperCase() === word).length;

  const totals: readonly [string, string, Tone, number][] = [
    ['working', 'Working', 'ok', status('working')],
    ['idle', 'Idle', 'idle', status('idle')],
    ['attention', 'Attention', 'wait', status('attention')],
    ['offline', 'Offline', 'idle', status('offline')],
    ['verified', 'Verified', 'ok', gate('VERIFIED')],
    ['awaiting', 'Awaiting', 'wait', gate('AWAITING APPROVAL')],
    ['blocked', 'Blocked', 'fail', gate('BLOCKED')],
    ['unverified', 'Unverified', 'idle', gate('UNVERIFIED')],
  ];

  return (
    <div id="fleet-posture-strip" className={styles.totals} aria-label="Fleet posture summary">
      {totals.map(([id, label, tone, value]) => (
        <Panel key={id} bodyClassName={styles.total}>
          <StateChip tone={tone}>{label}</StateChip>
          <span className={styles.totalValue} id={`fleet-posture-${id}`}>
            {value}
          </span>
        </Panel>
      ))}
    </div>
  );
}
