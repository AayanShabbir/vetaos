import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  resolveStationReadState,
  StationPage,
  type StationReadState,
} from '../../components/StationReadout';
import { Segments } from '../../components/kit/kit';
import { useStation } from '../../shell/useStation';
import { BodyPanel } from './body/BodyPanel';
import { useFitness, type LogChoice } from './useFitness';
import { sampleVitals, VitalsPanel } from './vitals';
import { Bench } from './work/Bench';
import { Formula, FORMULA_ID } from './work/Formula';
import { LoadTape } from './work/LoadTape';
import { MusclePanel } from './work/MusclePanel';
import { SetLog } from './work/SetLog';
import { Providers, SourceLine, SourceOrder } from './work/Sources';
import { Weeks } from './work/Weeks';
import styles from './FitnessStation.module.css';

export interface FitnessStationProps {
  /** True only for the short outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
}

type FitnessPaneId = 'summary' | 'workouts' | 'trends';

const TABS: readonly { id: FitnessPaneId; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'workouts', label: 'Workouts' },
  // The id stays, because routes and saved links use it.
  { id: 'trends', label: 'Diagnostics' },
];

const NOUNS: Record<FitnessPaneId, string> = {
  summary: 'daily summary records',
  workouts: 'workouts',
  trends: 'trend points',
};

const LOGS = [
  { value: 'sample', label: 'Sample' },
  { value: 'typed', label: 'Mine' },
] as const;

const WIDE = '(width >= 2400px)';

/** From here on the working of the model fits beside the body. */
function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(WIDE);
    if (!query) return;
    const read = () => setWide(query.matches);
    query.addEventListener?.('change', read);
    return () => query.removeEventListener?.('change', read);
  }, []);
  return wide;
}

const normalizeFitnessPane = (raw: string | undefined): FitnessPaneId => {
  const value = (raw ?? '').toLowerCase();
  return value === 'workouts' || value === 'trends' ? value : 'summary';
};

/** Fitness: the body and the work behind it, the load model shown openly, and the owner's health readings. */
export function FitnessStation({ readState, isExiting = false }: FitnessStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const resolved = resolveStationReadState(readState);
  const pane = normalizeFitnessPane(activeSubTabs.fitness);
  const wide = useWide();
  const [askedFormula, setAskedFormula] = useState(0);

  const onConnections = useCallback(() => {
    selectSubTab('settings', 'connections');
    selectStation('settings');
  }, [selectStation, selectSubTab]);
  const onFormula = useCallback(() => {
    if (!document.getElementById(FORMULA_ID)) selectSubTab('fitness', 'workouts');
    setAskedFormula((count) => count + 1);
  }, [selectSubTab]);
  // After the tab with the formula is there.
  useEffect(() => {
    if (!askedFormula) return;
    const panel = document.getElementById(FORMULA_ID);
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView?.({ block: 'nearest' });
  }, [askedFormula]);

  const fitness = useFitness({
    cleared: resolved === 'denied' || resolved === 'empty',
    quiet: isExiting,
    onFormula,
    onConnections,
  });
  const { actions, choice, cleared } = fitness;
  const vitals = useMemo(() => (choice === 'sample' ? sampleVitals() : undefined), [choice]);

  return (
    <div className={styles.skin}>
      <StationPage
        station="fitness"
        title="Fitness"
        lede="Estimates from your own sets and readings. Not medical advice."
        tabs={TABS}
        activeTab={pane}
        onSelectTab={(id) => selectSubTab('fitness', id)}
        readState={resolved}
      >
        <div className={styles.screen} data-fitness-pane={pane}>
          <div className={styles.bar}>
            {cleared ? null : (
              <Segments
                ariaLabel="Whose numbers"
                options={LOGS}
                value={choice}
                onSelect={(next: LogChoice) => actions.log.run(next)}
              />
            )}
            <p className={styles.about}>
              {choice === 'sample'
                ? 'Made-up numbers, so you can see how it works.'
                : 'Only what you typed in. It stays on this Mac.'}
            </p>
            {resolved === 'local' ? null : (
              <SourceLine state={resolved} pane={pane} noun={NOUNS[pane]} action={actions.connections} />
            )}
          </div>
          {resolved === 'local' ? <Providers key={pane} pane={pane} action={actions.connections} /> : null}
          {pane === 'summary' ? (
            <div className={styles.summary} data-wide={wide || undefined}>
              <BodyPanel fitness={fitness} />
              <MusclePanel fitness={fitness} />
              <Bench fitness={fitness} />
              {wide ? (
                <>
                  <LoadTape fitness={fitness} />
                  <Weeks fitness={fitness} />
                  <SetLog fitness={fitness} />
                  <Formula fitness={fitness} />
                </>
              ) : null}
            </div>
          ) : pane === 'workouts' ? (
            <div className={styles.workouts} data-wide={wide || undefined}>
              <LoadTape fitness={fitness} hero />
              <Formula fitness={fitness} />
              <Weeks fitness={fitness} />
              <SetLog fitness={fitness} />
              {wide ? <MusclePanel fitness={fitness} /> : null}
              <SourceOrder fitness={fitness} />
            </div>
          ) : (
            <div className={styles.vitals}>
              <VitalsPanel data={vitals} />
            </div>
          )}
        </div>
      </StationPage>
    </div>
  );
}
