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

export interface SchoolStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
}

type SchoolPaneId = 'board' | 'calendar' | 'courses';

const SOURCE = 'Brightspace via MCPHub';

const TABS: readonly { id: SchoolPaneId; label: string }[] = [
  { id: 'board', label: 'Board' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'courses', label: 'Courses' },
];

const PANES: Record<SchoolPaneId, { title: string; description: string; noun: string }> = {
  board: {
    title: 'Assignments',
    description: 'Coursework due across Brightspace courses.',
    noun: 'assignments',
  },
  calendar: {
    title: 'Calendar',
    description: 'Due windows and class dates from Brightspace.',
    noun: 'calendar entries',
  },
  courses: {
    title: 'Courses',
    description: 'Course roster from Brightspace.',
    noun: 'courses',
  },
};

function normalizeSchoolPane(raw: string | undefined): SchoolPaneId {
  const value = (raw ?? '').toLowerCase();
  return value === 'calendar' || value === 'courses' ? value : 'board';
}

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') {
    return 'Brightspace via MCPHub denied this read. No assignments, calendar, or course data are shown, and no cached fallback is used.';
  }
  if (state === 'empty') {
    return `Brightspace via MCPHub returned no ${noun}.`;
  }
  return 'Brightspace via MCPHub is not connected in this build. No assignments, calendar, or course data are shown.';
}

/** School on Mars: read-only Brightspace station shell with honest unavailable, empty, and denied states. */
export function SchoolStation({ readState }: SchoolStationProps) {
  const { activeSubTabs, selectSubTab } = useStation();
  const resolved = resolveStationReadState(readState);
  const state: StationDataState = resolved === 'local' ? 'unavailable' : resolved;
  const pane = normalizeSchoolPane(activeSubTabs.school);
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const stateLabel = stationStateLabel(state === 'unavailable' ? 'unavailable' : state);

  return (
    <StationPage
      station="school"
      title="School"
      lede="Brightspace coursework, calendar, and courses. Read only."
      tabs={tabs}
      activeTab={pane}
      onSelectTab={(id) => selectSubTab('school', id)}
      readState={resolved}
    >
      <StationRegion title={meta.title} description={meta.description}>
        <StationStateView
          state={state}
          source={SOURCE}
          stateLabel={stateLabel}
          region={pane}
          testId={`school-${pane}-state`}
          body={stateBody(state, meta.noun)}
        />
      </StationRegion>
    </StationPage>
  );
}
