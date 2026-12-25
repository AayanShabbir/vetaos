import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Meta, Segments } from '../../components/kit/kit';
import { VitalsPanel, sampleBroken, sampleFewNights, sampleVitals } from '../../stations/fitness/vitals';
import styles from './VitalsLab.module.css';

interface Fed {
  label: string;
  make: () => unknown;
  now?: number;
}

const STATES = {
  sample: { label: 'Full', make: sampleVitals },
  nights: { label: 'Few nights', make: sampleFewNights },
  stale: {
    label: 'Stale',
    // Written as live, then looked at ten days later.
    make: () => ({ ...sampleVitals(), source: { state: 'live', as_of: '2026-12-24T12:04:00Z' } }),
    now: Date.parse('2027-01-03T18:00:00Z'),
  },
  broken: { label: 'Broken parts', make: sampleBroken },
  wrong: { label: 'Wrong file', make: () => ['not', 'a', 'health', 'file'] },
  empty: { label: 'Empty', make: () => null },
} satisfies Record<string, Fed>;

type State = keyof typeof STATES;

const OPTIONS = (Object.keys(STATES) as State[]).map((value) => ({ value, label: STATES[value].label }));

/** /lab/vitals. `?state=` picks what the panel is fed. */
export default function VitalsLab() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('state') ?? '';
  const state: State = Object.hasOwn(STATES, asked) ? (asked as State) : 'sample';
  const fed: Fed = STATES[state];
  const data = useMemo(() => fed.make(), [fed]);
  const [file, setFile] = useState<string | null>(null);
  return (
    <main className={styles.page}>
      <div className={styles.bar}>
        <h1>Vitals lab</h1>
        <Segments
          ariaLabel="What the panel is fed"
          options={OPTIONS}
          value={state}
          onSelect={(next) => setParams({ state: next }, { replace: true })}
        />
        <Meta>{file ? `The lab got ${file} and did nothing with it.` : 'Every number on this page is made up.'}</Meta>
      </div>
      <VitalsPanel data={data} now={fed.now} onImport={(f) => setFile(f.name)} />
    </main>
  );
}
