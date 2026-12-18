import { useMemo } from 'react';
import {
  StationPage,
  StationRegion,
  StationStateView,
  resolveStationReadState,
  stationStateLabel,
  type StationDataState,
  type StationReadState,
} from '../../components/StationReadout';
import { useStation } from '../../shell';

export interface FitnessStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
}

type FitnessPaneId = 'summary' | 'workouts' | 'trends';

const SOURCE = 'Hevy / MyFitnessPal / Fitdays';

const TABS: readonly { id: FitnessPaneId; label: string }[] = [
  { id: 'summary', label: 'Summary' },
  { id: 'workouts', label: 'Workouts' },
  { id: 'trends', label: 'Trends' },
];

const PANES: Record<FitnessPaneId, { title: string; description: string; noun: string }> = {
  summary: {
    title: 'Today',
    description: 'Training load, nutrition targets, and body metrics for today.',
    noun: 'daily summary records',
  },
  workouts: {
    title: 'Workouts',
    description: 'Workout history and routines from Hevy.',
    noun: 'workouts',
  },
  trends: {
    title: 'Trends',
    description: 'Weight and body-composition trends from Fitdays and MyFitnessPal.',
    noun: 'trend points',
  },
};

function normalizeFitnessPane(raw: string | undefined): FitnessPaneId {
  const value = (raw ?? '').toLowerCase();
  return value === 'workouts' || value === 'trends' ? value : 'summary';
}

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') {
    return 'Hevy / MyFitnessPal / Fitdays denied this read. No training, nutrition, or body metrics are shown, and no cached fallback is used.';
  }
  if (state === 'empty') {
    return `Hevy / MyFitnessPal / Fitdays returned no ${noun}.`;
  }
  return 'Hevy / MyFitnessPal / Fitdays is not connected in this build. No training, nutrition, or body metrics are shown.';
}

/** Fitness on Venus: read-only fitness station shell with honest unavailable, empty, and denied states. */
export function FitnessStation({ readState }: FitnessStationProps) {
  const { activeSubTabs, selectSubTab } = useStation();
  const resolved = resolveStationReadState(readState);
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeFitnessPane(activeSubTabs.fitness);
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const stateLabel = stationStateLabel(state === 'unavailable' ? 'unavailable' : state);

  return (
    <StationPage
      station="fitness"
      title="Fitness"
      lede="Training, nutrition, and body metrics. Read only."
      tabs={tabs}
      activeTab={pane}
      onSelectTab={(id) => selectSubTab('fitness', id)}
      readState={resolved}
    >
      <StationRegion title={meta.title} description={meta.description}>
        <StationStateView
          state={state}
          source={SOURCE}
          stateLabel={stateLabel}
          region={pane}
          testId={`fitness-${pane}-state`}
          body={stateBody(state, meta.noun)}
        />
      </StationRegion>
    </StationPage>
  );
}
