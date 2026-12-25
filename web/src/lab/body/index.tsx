import { useEffect, useRef, useState } from 'react';
import { Btn } from '../../components/kit/kit';
import { BodyHologram } from '../../body/BodyHologram';
import { emptyBody, regions, type BodyState, type Source } from '../../body/model';
import s from './lab.module.css';

const loads = [
  0.12, 0.48, 0.44, 0.36, 0.84, 0.65, 0.42, 0.88, 0.75, 0.74, 0.39, 0.22, 0.58, 0.12, 0.38, 0.24,
  0.14, 0.66, 0.58, 0.84, 0.48, 0.42, 0.32, 0.08,
];
const states = ['sample', 'live', 'stale', 'unknown', 'injured', 'partial'] as const;
type Fixture = (typeof states)[number];
const snapshot = Date.UTC(2026, 11, 24, 18, 24);

function fixture(mode: Fixture): BodyState {
  if (mode === 'unknown')
    return { ...emptyBody, source: { ...emptyBody.source, reason: 'No training data' } };
  const state: Source['state'] = mode === 'live' || mode === 'stale' ? mode : 'sample';
  const at = snapshot - (state === 'stale' ? 86400000 : 0);
  const data = { ...emptyBody.regions };
  regions.forEach((id, i) => {
    const missing =
      mode === 'partial' &&
      ['quads', 'forearms', 'abs_lower', 'chest_upper', 'calves'].includes(id);
    const value = loads[i]!;
    data[id] = missing
      ? emptyBody.regions[id]
      : {
          strain: value,
          recovery: Math.round(100 * (1 - value * 0.78)) / 100,
          lastTrained: new Date(at - 3600000 * Math.round(8 + 96 * (1 - value))).toISOString(),
          injured: mode === 'injured' && id === 'chest_upper',
        };
  });
  return {
    source: {
      state,
      asOf: new Date(at).toISOString(),
      reason: state === 'sample' ? undefined : 'SAMPLE · Simulated ' + state + ' source',
    },
    estimate: true,
    regions: data,
    heart: { bpm: 68, at: new Date(at - 12000).toISOString() },
    overall: { recovered: 0.74, strain: 0.62, usual: [0.48, 0.68] },
  };
}

export default function BodyLab() {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }, []);
  const [mode, setMode] = useState<Fixture>('sample');
  const [still, setStill] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  return (
    <main className={s.page} ref={root}>
      <BodyHologram
        data={fixture(mode)}
        reduced={still}
        controls={
          <div className={s.controls} aria-label="Sample scenarios" role="group">
            {states.map((state) => (
              <Btn key={state} aria-pressed={mode === state} onClick={() => setMode(state)}>
                {state[0]!.toUpperCase() + state.slice(1)}
              </Btn>
            ))}
            <Btn role="switch" aria-checked={still} onClick={() => setStill(!still)}>
              <span aria-hidden="true">{still ? '▣' : '□'}</span>Reduced motion
            </Btn>
          </div>
        }
      />
    </main>
  );
}
