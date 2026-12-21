import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  SourceLabel,
  StationPage,
  StationRegion,
  StationStateView,
  resolveStationReadState,
  stationStateLabel,
  type StationDataState,
  type StationReadState,
} from '../../components/StationReadout';
import { useStation } from '../../shell';
import type { SchoolBoardRow } from '../../shell/schoolBoard';
import styles from './SchoolStation.module.css';

export interface SchoolStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is unavailable. */
  readState?: StationReadState;
  /** Local example rows, provided by the shell. Never fetched from Brightspace here. */
  rows?: readonly SchoolBoardRow[];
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

/** School on Mars: read-only Brightspace station shell with honest state words and local example rows. */
export function SchoolStation({ readState, rows = [] }: SchoolStationProps) {
  const { activeSubTabs, selectSubTab, selectStation } = useStation();
  const resolved = resolveStationReadState(readState);
  const pane = normalizeSchoolPane(activeSubTabs.school);
  const tabs = useMemo(() => TABS, []);
  const meta = PANES[pane];
  const isLocal = resolved === 'local';
  const state: StationDataState = isLocal ? 'unavailable' : resolved;
  const stateLabel = stationStateLabel(state);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const openItems = rows;
  const exampleCount = openItems.filter((item) => item.provenance === 'example').length;
  const localCount = openItems.length - exampleCount;
  const allExamples = openItems.length > 0 && localCount === 0;
  const rowsProvenance =
    localCount === 0
      ? 'Rows: Example data'
      : exampleCount === 0
        ? 'Rows: Local item · source unverified'
        : `Rows: ${exampleCount} Example data, ${localCount} Local item · source unverified`;
  const rowsCopy =
    openItems.length === 0
      ? 'No rows are shown.'
      : allExamples
        ? 'Rows are local example data, not Brightspace data.'
        : exampleCount === 0
          ? 'Rows are local items with unverified source, not Brightspace data.'
          : 'Rows include example data and local items with unverified source; none are Brightspace data.';
  const selected = isLocal && pane === 'board'
    ? (openItems.find((item) => item.id === selectedId) ?? null)
    : null;

  const openConnections = () => {
    selectSubTab('settings', 'connections');
    selectStation('settings');
  };

  const closeDetails = () => {
    setPanelOpen(false);
    if (selectedId) rowRefs.current[selectedId]?.focus();
  };

  useEffect(() => {
    if (!panelOpen || !selectedId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPanelOpen(false);
      rowRefs.current[selectedId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [panelOpen, selectedId]);

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const last = openItems.length - 1;
      const nextIndex =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowDown'
              ? Math.min(index + 1, last)
              : Math.max(index - 1, 0);
      const next = openItems[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const item = openItems[index];
      if (!item) return;
      setSelectedId(item.id);
      setPanelOpen(true);
    }
  };

  const routeRow = (
    <p className={styles.routeLine}>
      <span className={styles.routeLabel}>Route</span>{' '}
      <button
        type="button"
        className={styles.routeBtn}
        data-testid="school-route-connections"
        onClick={openConnections}
      >
        Settings, Connections
      </button>
    </p>
  );

  const decision = (caption: string) => (
    <div className={styles.decisionRow}>
      <button
        type="button"
        className={styles.primaryBtn}
        data-testid="school-open-connections"
        onClick={openConnections}
      >
        Open Connections
      </button>
      <p className={styles.actionScope} data-testid="school-scope-caption">
        {caption}
      </p>
    </div>
  );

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
        {isLocal ? (
          <>
            <SourceLabel
              source={SOURCE}
              stateLabel="Unverified · not probed"
              region={pane}
              testId={`school-${pane}-source`}
              age={null}
            />
            <section className={styles.sourcePanel} data-testid="school-source-panel" aria-label="Source">
              <p className={styles.eyebrow}>Source</p>
              <h3 className={styles.sourceTitle}>{SOURCE}</h3>
              <p
                className={styles.stateLine}
                data-testid="school-source-state"
                data-source-state="unverified"
              >
                <span className={styles.stateGlyph} aria-hidden="true">
                  ◇
                </span>
                Unverified
              </p>
              <p className={styles.sourceCopy}>
                Source availability is unverified until probed. {rowsCopy}
              </p>
              <dl className={styles.kv}>
                <div className={styles.kvRow}>
                  <dt>Last sync</dt>
                  <dd>Never</dd>
                </div>
                <div className={styles.kvRow}>
                  <dt>Reason</dt>
                  <dd>Not probed</dd>
                </div>
                <div className={styles.kvRow}>
                  <dt>Route</dt>
                  <dd>
                    <button
                      type="button"
                      className={styles.routeBtn}
                      data-testid="school-route-connections"
                      onClick={openConnections}
                    >
                      Settings, Connections
                    </button>
                  </dd>
                </div>
              </dl>
            </section>
            {decision('Connecting lets School read assignments. It never submits work.')}
            {pane === 'board' ? (
              openItems.length > 0 ? (
                <div className={styles.boardLayout}>
                  <div className={styles.listCol}>
                    <p className={styles.rowsProvenance} data-testid="school-rows-provenance">
                      {rowsProvenance}
                    </p>
                    <ul
                      className={styles.rows}
                      data-testid="school-rows"
                      aria-label={allExamples ? 'Example assignments' : 'Assignment rows'}
                    >
                      {openItems.map((item, index) => {
                        const isSelected = selectedId === item.id;
                        const tabStop = isSelected || (!selectedId && index === 0);
                        return (
                          <li
                            key={item.id}
                            className={styles.row}
                            data-testid={`school-row-${item.id}`}
                          >
                            <button
                              type="button"
                              ref={(element) => {
                                rowRefs.current[item.id] = element;
                              }}
                              className={styles.rowBtn}
                              tabIndex={tabStop ? 0 : -1}
                              aria-current={isSelected ? 'true' : undefined}
                              onClick={() => {
                                setSelectedId(item.id);
                                setPanelOpen(true);
                              }}
                              onKeyDown={(event) => handleRowKeyDown(event, index)}
                            >
                              <span className={styles.rowIndex} aria-hidden="true">
                                {String(index + 1).padStart(2, '0')}
                              </span>
                              <span className={styles.rowChip}>
                                {item.provenance === 'example' ? 'Example' : 'Local item'}
                              </span>
                              <span className={styles.rowTitle}>{item.title}</span>
                              <span className={styles.rowDue}>{item.dueLabel}</span>
                              <span className={styles.rowChevron} aria-hidden="true">
                                ›
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  {selected && panelOpen ? (
                    <aside
                      className={styles.inspector}
                      aria-labelledby="school-inspector-title"
                      data-testid="school-inspector"
                    >
                      <p className={styles.eyebrow}>Selected assignment</p>
                      <h3 id="school-inspector-title" className={styles.inspectorTitle}>
                        {selected.title}
                      </h3>
                      <p className={styles.sourceCopy}>{selected.meta}</p>
                      <dl className={styles.kv}>
                        <div className={styles.kvRow}>
                          <dt>Due</dt>
                          <dd>{selected.dueLabel}</dd>
                        </div>
                        <div className={styles.kvRow}>
                          <dt>Source</dt>
                          <dd>
                            {selected.provenance === 'example'
                              ? 'Example data · local fixture, not from Brightspace'
                              : 'Local item · source unverified, not from Brightspace'}
                          </dd>
                        </div>
                      </dl>
                      <p className={styles.sourceCopy}>
                        Read only. Selecting a row shows details only and never submits work.
                      </p>
                      <div className={styles.decisionRow}>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={closeDetails}
                        >
                          Close details
                        </button>
                        <p className={styles.actionScope}>
                          Esc closes details. Focus stays on the selected row.
                        </p>
                      </div>
                    </aside>
                  ) : null}
                </div>
              ) : (
                <p className={styles.rowsEmpty} data-testid="school-rows-empty">
                  No open local rows. Source status is still unverified.
                </p>
              )
            ) : (
              <p className={styles.rowsEmpty} data-testid={`school-${pane}-local-note`}>
                No local example {meta.noun} in this build. Nothing is shown as current.
              </p>
            )}
          </>
        ) : (
          <>
            <StationStateView
              state={state}
              source={SOURCE}
              stateLabel={stateLabel}
              region={pane}
              testId={`school-${pane}-state`}
              body={stateBody(state, meta.noun)}
            />
            {routeRow}
            {state === 'denied'
              ? decision(
                  'Opening Connections shows the access route. It does not change Brightspace permissions.',
                )
              : state === 'unavailable'
                ? decision('Connecting lets School read assignments. It never submits work.')
                : null}
          </>
        )}
      </StationRegion>
    </StationPage>
  );
}
