import { useEffect, useMemo } from 'react';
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
import { HARNESS_SPECS, UNAVAILABLE_HARNESS_LABEL, resolveHarnessRecord } from '../../data/harnesses';
import { useEngine } from '../../data/engineStore';
import { STATION_MENUS, STATIONS } from '../../data/shell';
import { useOptics, type GlassMode, type ThemeMode } from '../../hooks/useOptics';
import { useStation } from '../../shell';
import styles from './SettingsEngine.module.css';
import {
  clearSettingsAnchor,
  focusSettingsAnchor,
  selectSettings,
} from './settingsSelection';
import { settingsPageAnchorId } from './settingsAnchor';

export interface SettingsStationProps {
  /** True only for the 160 ms outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is local preferences. */
  readState?: StationReadState;
}

type SettingsPaneId = 'general' | 'appearance' | 'harnesses' | 'stations' | 'connections';

const PAGE_META: Record<
  SettingsPaneId,
  { title: string; description: string; source: string; noun: string }
> = {
  general: {
    title: 'General',
    description: 'Workspace preferences for opening VetaOS.',
    source: 'VetaOS local preferences',
    noun: 'preference rows',
  },
  appearance: {
    title: 'Appearance',
    description: 'Theme and glass preferences. These are local display controls only.',
    source: 'VetaOS local preferences',
    noun: 'appearance rows',
  },
  harnesses: {
    title: 'Harnesses',
    description: 'Built-in harness roster. Static list, not live status. Read only in this batch.',
    source: 'VetaOS built-in roster',
    noun: 'harnesses',
  },
  stations: {
    title: 'Stations',
    description: 'Stations available in the solar shell.',
    source: 'VetaOS station registry',
    noun: 'stations',
  },
  connections: {
    title: 'Connections',
    description: 'Read-only source list. No connect controls exist in this batch.',
    source: 'Connectors inventory',
    noun: 'connections',
  },
};

const TABS: readonly { id: SettingsPaneId; label: string }[] = [
  ...STATION_MENUS.settings.map((item) => ({ id: item.id as SettingsPaneId, label: item.label })),
  { id: 'connections', label: 'Connections' },
];

const GENERAL_ROWS: readonly { label: string; value: string }[] = [
  { label: 'Launch at login', value: 'Off' },
  { label: 'Default station', value: 'Life' },
  { label: 'Language', value: 'English' },
  { label: 'Time format', value: '12h' },
  { label: 'Account', value: 'Aayan' },
];

const CONNECTIONS: readonly { id: string; source: string; status: string }[] = [
  { id: 'brightspace', source: 'Brightspace via MCPHub', status: 'Unavailable · not connected' },
  { id: 'hevy', source: 'Hevy', status: 'Unavailable · not connected' },
  { id: 'myfitnesspal', source: 'MyFitnessPal', status: 'Unavailable · not connected' },
  { id: 'fitdays', source: 'Fitdays', status: 'Unavailable · not connected' },
  { id: 'alpaca', source: 'Alpaca paper (unverified)', status: 'Unavailable · not connected' },
  {
    id: 'savant-olympus',
    source: 'Savant Olympus',
    status: 'Unavailable · Olympus read port not built',
  },
];

const THEMES: readonly { id: ThemeMode; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
];

const GLASS_MODES: readonly { id: GlassMode; label: string }[] = [
  { id: 'crystal', label: 'Crystal' },
  { id: 'frosted', label: 'Frosted' },
  { id: 'solid', label: 'Solid' },
];

function normalizePage(raw: string | undefined): SettingsPaneId {
  const value = (raw ?? '').toLowerCase();
  if (
    value === 'general' ||
    value === 'appearance' ||
    value === 'harnesses' ||
    value === 'stations' ||
    value === 'connections'
  ) {
    return value;
  }
  return 'general';
}

function unavailableBody(): string {
  return 'Local preferences could not be read. No settings are shown.';
}

export function SettingsStation({ isExiting = false, readState }: SettingsStationProps) {
  const { activeSubTabs, selectSubTab } = useStation();
  const { liveHarnessNames } = useEngine();
  const unavailableHarnesses = [
    ...new Set(liveHarnessNames.filter((name) => !resolveHarnessRecord(name).spec)),
  ];
  const { optics, setTheme, setGlass, setReducedMotion, setReduceTransparency } = useOptics();
  const page = normalizePage(activeSubTabs.settings);
  const meta = PAGE_META[page];
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const tabs = useMemo(() => TABS, []);

  useEffect(() => {
    if (isExiting) return;
    const anchorId = settingsPageAnchorId(page === 'connections' ? 'general' : page);
    selectSettings(anchorId);
    focusSettingsAnchor(anchorId);
  }, [isExiting, page]);

  useEffect(() => () => clearSettingsAnchor(), []);

  const stateLabel = dataState
    ? stationStateLabel(dataState, 'Unavailable · local preferences unavailable')
    : 'Local';

  return (
    <StationPage
      station="settings"
      title="Settings"
      lede="General, Appearance, Harnesses, Stations, and read-only Connections."
      tabs={tabs}
      activeTab={page}
      onSelectTab={(id) => selectSubTab('settings', id)}
      readState={resolved}
    >
      <StationRegion title={meta.title} description={meta.description}>
        {dataState ? (
          <StationStateView
            state={dataState}
            source={meta.source}
            stateLabel={stateLabel}
            region={page}
            testId={`settings-${page}-state`}
            body={
              dataState === 'denied'
                ? 'VetaOS local settings denied this read. No settings are shown, and no cached fallback is used.'
                : dataState === 'empty'
                  ? `${meta.source} returned no ${meta.noun}.`
                  : unavailableBody()
            }
          />
        ) : (
          <>
            <SourceLabel
              source={meta.source}
              stateLabel={page === 'harnesses' ? 'Static list · not live status' : stateLabel}
              region={page}
              testId={`settings-${page}-source`}
              age={page === 'harnesses' ? null : 'current session'}
            />

            {page === 'general' ? (
              <dl className={styles.rows} data-testid="settings-general-rows">
                {GENERAL_ROWS.map((row) => (
                  <div key={row.label} className={styles.row}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {page === 'appearance' ? (
              <div className={styles.controls} data-testid="settings-appearance-controls">
                <div className={styles.controlGroup}>
                  <span className={styles.controlLabel}>Theme</span>
                  <div className={styles.buttonRow} role="group" aria-label="Theme">
                    {THEMES.map((theme) => (
                      <button
                        key={theme.id}
                        type="button"
                        className={styles.optionBtn}
                        data-testid={`settings-theme-${theme.id}`}
                        aria-pressed={optics.theme === theme.id ? 'true' : 'false'}
                        onClick={() => setTheme(theme.id)}
                      >
                        {theme.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.controlGroup}>
                  <span className={styles.controlLabel}>Glass</span>
                  <div className={styles.buttonRow} role="group" aria-label="Glass">
                    {GLASS_MODES.map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        className={styles.optionBtn}
                        data-testid={`settings-glass-${mode.id}`}
                        aria-pressed={optics.glass === mode.id ? 'true' : 'false'}
                        onClick={() => setGlass(mode.id)}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.buttonRow}>
                  <button
                    type="button"
                    role="switch"
                    className={styles.optionBtn}
                    data-testid="settings-toggle-reduced-motion"
                    aria-checked={optics.reducedMotion ? 'true' : 'false'}
                    onClick={() => setReducedMotion(!optics.reducedMotion)}
                  >
                    Reduce motion: {optics.reducedMotion ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    role="switch"
                    className={styles.optionBtn}
                    data-testid="settings-toggle-reduced-transparency"
                    aria-checked={optics.reduceTransparency ? 'true' : 'false'}
                    onClick={() => setReduceTransparency(!optics.reduceTransparency)}
                  >
                    Reduce transparency: {optics.reduceTransparency ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            ) : null}

            {page === 'harnesses' ? (
              <ul className={styles.rows} data-testid="settings-harness-rows">
                {HARNESS_SPECS.map((harness) => (
                  <li
                    key={harness.id}
                    className={styles.row}
                    data-testid={`settings-harness-${harness.id}`}
                    data-harness-sprite={harness.id}
                  >
                    <span>{harness.name}</span>
                    <span className={styles.valueMono}>{harness.model || '—'}</span>
                  </li>
                ))}
                {unavailableHarnesses.map((name) => (
                  <li
                    key={`unavailable-${name}`}
                    className={styles.row}
                    data-testid={`settings-harness-unavailable-${name}`}
                  >
                    <span>{UNAVAILABLE_HARNESS_LABEL}</span>
                    <span className={styles.valueMono}>—</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {page === 'stations' ? (
              <ul className={styles.rows} data-testid="settings-station-rows">
                {STATIONS.map((station) => (
                  <li key={station.id} className={styles.row} data-testid={`settings-station-${station.id}`}>
                    <span>{station.label}</span>
                    <span>Visible</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {page === 'connections' ? (
              <div className={styles.connectionsWrap}>
                <ul className={styles.rows} data-testid="settings-connection-list">
                  {CONNECTIONS.map((connection) => (
                    <li
                      key={connection.id}
                      className={styles.row}
                      data-testid={`settings-connection-${connection.id}`}
                      data-status={connection.status}
                    >
                      <span>{connection.source}</span>
                      <span className={styles.connectionStatus}>{connection.status}</span>
                    </li>
                  ))}
                </ul>
                <p className={styles.note} data-testid="settings-connections-note">
                  connectors-inventory.md is not present in this checkout. Rows list the sources named in the B7 decisions file.
                </p>
              </div>
            ) : null}
          </>
        )}
      </StationRegion>
    </StationPage>
  );
}
