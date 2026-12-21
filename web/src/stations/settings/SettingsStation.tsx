import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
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
import { HARNESS_SPECS } from '../../data/harnesses';
import { useOptics, type GlassMode, type ThemeMode } from '../../hooks/useOptics';
import { useStation } from '../../shell';
import {
  LEGACY_SETTINGS_PAGES,
  SETTINGS_LICENSE_HREF,
  SETTINGS_SHIPPED_ATTRIBUTION,
  type LegacySettingsPageId,
} from '../../settingsMetadata';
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

type SettingsPaneId = 'general' | 'appearance' | 'harnesses' | 'stations' | 'connections' | LegacySettingsPageId;

type SettingsPaneMeta = { title: string; description: string; source: string; noun: string };

const PAGE_META: Record<Exclude<SettingsPaneId, LegacySettingsPageId>, SettingsPaneMeta> = {
  general: {
    title: 'General',
    description: 'Static workspace defaults shown as labels, not live preferences.',
    source: 'VetaOS static defaults',
    noun: 'default rows',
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
    description: 'Read-only list of sources VetaOS will read.',
    source: 'VetaOS connection list',
    noun: 'connections',
  },
};

const LEGACY_COPY: Record<
  LegacySettingsPageId,
  { description: string; source: string; stateLabel: string; note: string; rowValue: string }
> = {
  wallpaper: {
    description: 'Static description of the solar-system backdrop.',
    source: 'VetaOS static backdrop',
    stateLabel: 'Static description · not a preference',
    note: 'The solar-system backdrop is static. No wallpaper preference is read or changed.',
    rowValue: 'Static solar-system backdrop',
  },
  notifications: {
    description: 'Notification preferences are unavailable in this build.',
    source: 'VetaOS built-in metadata',
    stateLabel: 'Unavailable · not a preference',
    note: 'Notification preferences are unavailable in this build. Nothing is enabled, read, or changed here.',
    rowValue: 'Unavailable',
  },
  privacy: {
    description: 'Privacy and security preferences are read-only in this build.',
    source: 'VetaOS built-in metadata',
    stateLabel: 'Read-only · not a preference',
    note: 'Privacy and security preferences are read-only in this build. No permission or telemetry setting is read or changed here.',
    rowValue: 'Read-only',
  },
  about: {
    description: 'Static attribution and notice link only.',
    source: 'VetaOS built-in notices',
    stateLabel: 'Static attribution · not live status',
    note: 'Static attribution and license notice link only. No version or preference is read here.',
    rowValue: '',
  },
};

function pageMeta(page: SettingsPaneId): SettingsPaneMeta {
  const legacy = LEGACY_SETTINGS_PAGES.find((candidate) => candidate.id === page);
  if (legacy) {
    const copy = LEGACY_COPY[legacy.id];
    return {
      title: legacy.label,
      description: copy.description,
      source: copy.source,
      noun: 'metadata rows',
    };
  }
  return PAGE_META[page as Exclude<SettingsPaneId, LegacySettingsPageId>];
}

function stateBody(
  page: SettingsPaneId,
  dataState: StationDataState,
  source: string,
  noun: string,
  isLegacy: boolean,
): string {
  if (dataState === 'denied') {
    if (page === 'harnesses') {
      return 'Access was denied for this read. No harnesses are shown and no cached fallback is used.';
    }
    if (isLegacy) {
      return 'Access was denied for this read. No static metadata is shown and no cached fallback is used.';
    }
    if (page === 'general') {
      return 'VetaOS static defaults denied this read. No defaults are shown, and no cached fallback is used.';
    }
    return 'VetaOS local settings denied this read. No settings are shown, and no cached fallback is used.';
  }
  if (dataState === 'empty') {
    if (isLegacy) return 'No static metadata is available.';
    if (page === 'general') return 'No static defaults are available.';
    return `${source} returned no ${noun}.`;
  }
  if (page === 'harnesses') return 'The built-in roster could not be read. No harnesses are shown.';
  if (isLegacy) return 'The static metadata could not be read. No rows are shown.';
  if (page === 'general') return 'Static defaults could not be read. No defaults are shown.';
  return unavailableBody();
}

const TABS: readonly { id: SettingsPaneId; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'harnesses', label: 'Harnesses' },
  { id: 'stations', label: 'Stations' },
  ...LEGACY_SETTINGS_PAGES.map((page) => ({ id: page.id, label: page.label })),
  { id: 'connections', label: 'Connections' },
];

const STATIONS: readonly { id: string; label: string }[] = [
  { id: 'life', label: 'Life' },
  { id: 'school', label: 'School' },
  { id: 'fitness', label: 'Fitness' },
  { id: 'money', label: 'Money' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'engine', label: 'Engine' },
  { id: 'settings', label: 'Settings' },
];

const GENERAL_ROWS: readonly { label: string; value: string }[] = [
  { label: 'Launch at login', value: 'Off' },
  { label: 'Default station', value: 'Life' },
  { label: 'Language', value: 'English' },
  { label: 'Time format', value: '12h' },
  { label: 'Account', value: 'Aayan' },
];

const CONNECTIONS: readonly { id: string; source: string; status: string }[] = [
  { id: 'brightspace', source: 'Brightspace via MCPHub', status: 'Not connected' },
  { id: 'hevy', source: 'Hevy', status: 'Not connected' },
  { id: 'myfitnesspal', source: 'MyFitnessPal', status: 'Not connected' },
  { id: 'fitdays', source: 'Fitdays', status: 'Not connected' },
  { id: 'alpaca', source: 'Alpaca paper (unverified)', status: 'Not connected' },
  { id: 'savant-olympus', source: 'Savant Olympus', status: 'Not connected' },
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
  const legacy = LEGACY_SETTINGS_PAGES.find((page) => page.id === value);
  return legacy ? legacy.id : 'general';
}

function unavailableBody(): string {
  return 'Local preferences could not be read. No settings are shown.';
}

type HarnessChipTone = 'neutral' | 'approval' | 'unverified';

function HarnessChip({
  glyph,
  label,
  tone = 'neutral',
}: {
  glyph: string;
  label: string;
  tone?: HarnessChipTone;
}) {
  const toneClass =
    tone === 'approval'
      ? styles.chipApproval
      : tone === 'unverified'
        ? styles.chipUnverified
        : styles.chipNeutral;
  return (
    <span className={`${styles.harnessChip} ${toneClass}`}>
      <span className={styles.chipGlyph} aria-hidden="true">
        {glyph}
      </span>
      {label}
    </span>
  );
}

function EvidenceRow({
  label,
  value,
  chip,
}: {
  label: string;
  value: ReactNode;
  chip?: ReactNode;
}) {
  return (
    <div className={styles.evidenceRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {chip ? <dd className={styles.evidenceChip}>{chip}</dd> : null}
    </div>
  );
}

export function SettingsStation({ isExiting = false, readState }: SettingsStationProps) {
  const { activeSubTabs, selectSubTab } = useStation();
  const { optics, setTheme, setGlass, setReducedMotion, setReduceTransparency } = useOptics();
  const page = normalizePage(activeSubTabs.settings);
  const meta = pageMeta(page);
  const legacyPage = LEGACY_SETTINGS_PAGES.find((candidate) => candidate.id === page) ?? null;
  const legacyCopy = legacyPage ? LEGACY_COPY[legacyPage.id] : null;
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const tabs = useMemo(() => TABS, []);
  const [selectedHarnessId, setSelectedHarnessId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selectedHarness = HARNESS_SPECS.find((harness) => harness.id === selectedHarnessId) ?? null;

  useEffect(() => {
    if (page !== 'harnesses' || !panelOpen || !selectedHarnessId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPanelOpen(false);
      rowRefs.current[selectedHarnessId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [page, panelOpen, selectedHarnessId]);

  const handleHarnessKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const last = HARNESS_SPECS.length - 1;
      const nextIndex =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowDown'
              ? Math.min(index + 1, last)
              : Math.max(index - 1, 0);
      const next = HARNESS_SPECS[nextIndex];
      if (!next) return;
      setSelectedHarnessId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const harness = HARNESS_SPECS[index];
      if (!harness) return;
      setSelectedHarnessId(harness.id);
      setPanelOpen(true);
    }
  };

  useEffect(() => {
    if (isExiting) return;
    const anchorId = settingsPageAnchorId(page === 'connections' ? 'general' : page);
    selectSettings(anchorId);
    focusSettingsAnchor(anchorId);
  }, [isExiting, page]);

  useEffect(() => () => clearSettingsAnchor(), []);

  const stateLabel = dataState
    ? stationStateLabel(
        dataState,
        page === 'harnesses'
          ? 'Unavailable · built-in roster unavailable'
          : legacyPage
            ? 'Unavailable · built-in metadata unavailable'
            : page === 'general'
              ? 'Unavailable · static defaults unavailable'
              : page === 'stations'
                ? 'Unavailable · station registry unavailable'
                : 'Unavailable · local preferences unavailable',
      )
    : 'Local';

  const sourceStateLabel = legacyCopy
    ? legacyCopy.stateLabel
    : page === 'harnesses' || page === 'stations'
      ? 'Static list · not live status'
      : page === 'general'
        ? 'Static defaults · not live preferences'
        : stateLabel;

  return (
    <StationPage
      station="settings"
      title="Settings"
      lede="General, Appearance, Harnesses, Stations, Connections, and static Wallpaper, Notifications, Privacy & Security, and About panes."
      tabs={tabs}
      activeTab={page}
      onSelectTab={(id) => selectSubTab('settings', id)}
      readState={resolved}
    >
      <StationRegion title={meta.title} description={meta.description}>
        {dataState ? (
          <>
            <StationStateView
              state={dataState}
              source={meta.source}
              stateLabel={stateLabel}
              region={page}
              testId={`settings-${page}-state`}
              body={stateBody(page, dataState, meta.source, meta.noun, Boolean(legacyPage))}
            />
            {page === 'harnesses' && (dataState === 'denied' || dataState === 'unavailable') ? (
              <div className={styles.stateActions}>
                <button
                  type="button"
                  className={styles.routeBtn}
                  onClick={() => selectSubTab('settings', 'connections')}
                >
                  Open Connections
                </button>
                <p className={styles.actionScope}>
                  Opens Settings, Connections. This screen cannot change access.
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <SourceLabel
              source={meta.source}
              stateLabel={sourceStateLabel}
              region={page}
              testId={`settings-${page}-source`}
              age={page === 'appearance' ? 'current session' : null}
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
              <div className={styles.harnessesWrap}>
                <p className={styles.countLine} data-testid="settings-harness-count">
                  {HARNESS_SPECS.length} listed · approval status unknown
                </p>
                <div className={styles.harnessLayout}>
                  <ul className={styles.harnessRows} data-testid="settings-harness-rows">
                    {HARNESS_SPECS.map((harness, index) => {
                      const selected = selectedHarnessId === harness.id;
                      const tabStop = selected || (!selectedHarnessId && index === 0);
                      return (
                        <li
                          key={harness.id}
                          className={styles.harnessRow}
                          data-testid={`settings-harness-${harness.id}`}
                          data-harness-sprite={harness.id}
                        >
                          <button
                            type="button"
                            ref={(element) => {
                              rowRefs.current[harness.id] = element;
                            }}
                            className={styles.harnessRowBtn}
                            tabIndex={tabStop ? 0 : -1}
                            aria-current={selected ? 'true' : undefined}
                            onClick={() => {
                              setSelectedHarnessId(harness.id);
                              setPanelOpen(true);
                            }}
                            onKeyDown={(event) => handleHarnessKeyDown(event, index)}
                          >
                            <span className={styles.rowIndex} aria-hidden="true">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <span className={styles.rowBody}>
                              <span className={styles.rowTitle}>{harness.name}</span>
                              <span className={styles.rowModel}>
                                {harness.model || '—'}
                                <HarnessChip glyph="◦" label="Label only" />
                              </span>
                            </span>
                            <HarnessChip glyph="◇" label="Unverified" tone="unverified" />
                            <span className={styles.rowMeta}>Not yet probed</span>
                            <span className={styles.rowChevron} aria-hidden="true">
                              ›
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {selectedHarness && panelOpen ? (
                    <aside
                      className={styles.harnessPanel}
                      aria-labelledby="settings-harness-panel-title"
                    >
                      <p className={styles.panelEyebrow}>Harness evidence</p>
                      <h3 id="settings-harness-panel-title" className={styles.panelTitle}>
                        {selectedHarness.name}
                      </h3>
                      <p className={styles.panelStatus}>
                        <HarnessChip
                          glyph="◇"
                          label="Unverified · not yet probed"
                          tone="unverified"
                        />
                      </p>
                      <p className={styles.panelCopy}>
                        Built-in roster only. No probe has run, so no host evidence is available
                        and approval status is unknown.
                      </p>
                      <dl className={styles.evidenceRows}>
                        <EvidenceRow
                          label="HOST"
                          value="Not yet probed"
                          chip={<HarnessChip glyph="◇" label="Unverified" tone="unverified" />}
                        />
                        <EvidenceRow
                          label="MODEL LABEL"
                          value={selectedHarness.model || '—'}
                          chip={<HarnessChip glyph="◦" label="Label only" />}
                        />
                        <EvidenceRow
                          label="ACCOUNT"
                          value="Not linked"
                          chip={
                            <HarnessChip
                              glyph="◇"
                              label="Requires owner approval"
                              tone="approval"
                            />
                          }
                        />
                        <EvidenceRow
                          label="CAPABILITY"
                          value="Not granted"
                          chip={
                            <HarnessChip
                              glyph="◇"
                              label="Requires owner approval"
                              tone="approval"
                            />
                          }
                        />
                        <EvidenceRow
                          label="DATA CLASS"
                          value="Not set"
                          chip={
                            <HarnessChip
                              glyph="◇"
                              label="Requires owner approval"
                              tone="approval"
                            />
                          }
                        />
                        <EvidenceRow
                          label="COST CEILING"
                          value="Not set"
                          chip={
                            <HarnessChip
                              glyph="◇"
                              label="Requires owner approval"
                              tone="approval"
                            />
                          }
                        />
                        <EvidenceRow
                          label="LAST PROBE"
                          value="Not yet probed"
                          chip={<HarnessChip glyph="◇" label="Unverified" tone="unverified" />}
                        />
                        <EvidenceRow
                          label="REASON"
                          value="No probe has run"
                          chip={<HarnessChip glyph="◇" label="Unverified" tone="unverified" />}
                        />
                        <EvidenceRow
                          label="ROUTE"
                          value={
                            <button
                              type="button"
                              className={styles.routeBtn}
                              onClick={() => selectSubTab('settings', 'connections')}
                            >
                              Settings, Connections
                            </button>
                          }
                        />
                      </dl>
                      <p className={styles.panelNote}>
                        Per-harness host, account, capability, data class and cost ceiling are
                        approved separately. Nothing can be switched on here.
                      </p>
                    </aside>
                  ) : (
                    <aside
                      className={styles.harnessPanel}
                      aria-labelledby="settings-harness-summary-title"
                    >
                      <p className={styles.panelEyebrow}>Roster summary</p>
                      <h3 id="settings-harness-summary-title" className={styles.panelTitle}>
                        Built-in harness roster
                      </h3>
                      <p className={styles.panelStatus}>
                        <HarnessChip glyph="○" label="Static list · not live status" />
                      </p>
                      <p className={styles.panelCopy}>
                        Read-only until the owner approves each harness. A model label is not
                        coverage.
                      </p>
                      <dl className={styles.evidenceRows}>
                        <EvidenceRow label="LISTED" value={`${HARNESS_SPECS.length} harnesses`} />
                        <EvidenceRow
                          label="APPROVED"
                          value="Unknown"
                          chip={
                            <HarnessChip
                              glyph="◇"
                              label="Requires owner approval"
                              tone="approval"
                            />
                          }
                        />
                        <EvidenceRow
                          label="LAST PROBE"
                          value="Not yet probed"
                          chip={<HarnessChip glyph="◇" label="Unverified" tone="unverified" />}
                        />
                        <EvidenceRow
                          label="ROUTE"
                          value={
                            <button
                              type="button"
                              className={styles.routeBtn}
                              onClick={() => selectSubTab('settings', 'connections')}
                            >
                              Settings, Connections
                            </button>
                          }
                        />
                      </dl>
                      <p className={styles.panelNote}>
                        Select a row to inspect. Approval status is unknown.
                      </p>
                    </aside>
                  )}
                </div>
              </div>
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
                <p className={styles.note} data-testid="settings-connections-note">
                  Connection status is not tracked yet. Sources VetaOS will read:
                </p>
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
              </div>
            ) : null}

            {legacyPage && legacyCopy ? (
              <div className={styles.connectionsWrap}>
                <p className={styles.note} data-testid={`settings-${legacyPage.id}-note`}>
                  {legacyCopy.note}
                </p>
                <dl className={styles.rows} data-testid={`settings-${legacyPage.id}-rows`}>
                  {legacyPage.rows.map((row) => (
                    <div
                      key={row.id}
                      className={styles.row}
                      data-testid={`settings-${legacyPage.id}-row-${row.id}`}
                    >
                      <dt>{row.label}</dt>
                      <dd>
                        {legacyPage.id === 'about' && row.id === 'open-source-licenses' ? (
                          <a
                            className={styles.routeBtn}
                            data-testid="settings-about-license-link"
                            href={SETTINGS_LICENSE_HREF}
                          >
                            View third-party notices
                          </a>
                        ) : legacyPage.id === 'about' && row.id === 'grok-antigravity' ? (
                          SETTINGS_SHIPPED_ATTRIBUTION
                        ) : (
                          legacyCopy.rowValue
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </>
        )}
      </StationRegion>
    </StationPage>
  );
}
