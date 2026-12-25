import { Panel } from '../../../components/kit/kit';
import { SIGNAL_IDS, type SignalId } from './contract';
import { SourceTag } from './marks';
import { NAMES, PARTS_NEEDED, USUAL_DAYS } from './model';
import styles from './Vitals.module.css';

/** How the importer makes one number a day. */
const RULES: Record<SignalId, string> = {
  resting_hr: 'last of the day, in bpm',
  hrv_sdnn: 'mean of the day, in ms',
  sleep_hours: 'the night and its naps, in hours',
  respiratory_rate: 'mean of the day, in breaths a minute',
  spo2: 'mean of the day, in %',
  wrist_temp: 'the night, in °C',
  vo2max: 'last of the day, in ml/kg/min',
  steps: 'total of the day',
  active_energy: 'total of the day, in kcal',
  exercise_minutes: 'total of the day, in minutes',
  weight: 'last of the day, in kg',
};

/** Beside the import steps: what the file will fill in. Every line is true before there is any data. */
export function WhatIsRead({ nightsNeeded }: { nightsNeeded: number }) {
  return (
    <Panel
      title="What is read"
      meta="one number a day"
      aria-label="What is read"
      actions={<SourceTag state="unknown" />}
    >
      <ul className={styles.readList}>
        {SIGNAL_IDS.map((id) => (
          <li key={id}>
            <span>{NAMES[id]}</span>
            <span>{RULES[id]}</span>
          </li>
        ))}
        <li>
          <span>Workouts</span>
          <span>kind, minutes, energy and heart rate</span>
        </li>
      </ul>
      <p className={styles.why}>
        Your usual needs {nightsNeeded} days with data in the {USUAL_DAYS} before the last one. The readiness score needs{' '}
        {PARTS_NEEDED} signals with that. Other kinds of record are skipped.
      </p>
    </Panel>
  );
}
