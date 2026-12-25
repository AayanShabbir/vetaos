import { useCallback, useEffect, useMemo, type KeyboardEvent, type ReactNode } from 'react';
import { pressAction, type NamedAction } from '../../actions/namedActions';
import { Panel } from '../../components/deck';
import { Btn } from '../../components/kit/kit';
import {
  StationStateView,
  resolveStationReadState,
  stationStateLabel,
  type StationDataState,
  type StationReadState,
} from '../../components/StationReadout';
import { useStation } from '../../shell/useStation';
import { SETTINGS_NAV, type SettingsPaneId } from '../../settingsMetadata';
import { About } from './panes/About';
import { Appearance } from './panes/Appearance';
import { Connections } from './panes/Connections';
import { General } from './panes/General';
import { Ground } from './panes/Ground';
import { Harnesses } from './panes/Harnesses';
import { Keys } from './panes/Keys';
import { Privacy } from './panes/Privacy';
import { Sound } from './panes/Sound';
import { useActions, type PaneProps } from './parts';
import { settingsPageAnchorId } from './settingsAnchor';
import { clearSettingsAnchor, focusSettingsAnchor, selectSettings } from './settingsSelection';
import styles from './SettingsStation.module.css';

export interface SettingsStationProps {
  /** True only for the short outgoing copy rendered by StationSwitcher. */
  isExiting?: boolean;
  /** Read state override for tests and the gallery. Shipped default is local preferences. */
  readState?: StationReadState;
}

const PAGES = SETTINGS_NAV.flatMap((group) => group.pages);

interface PageCopy {
  source: string;
  stateLabel: string;
  age?: string;
  /** What the page says when its source is not there. */
  states: Record<StationDataState, string>;
  unavailableLabel: string;
}

const LOCAL: Pick<PageCopy, 'states' | 'unavailableLabel'> = {
  states: {
    denied: 'VetaOS local settings denied this read. No settings are shown, and no cached fallback is used.',
    empty: 'This browser returned no settings.',
    unavailable: 'Local preferences could not be read. No settings are shown.',
  },
  unavailableLabel: 'Unavailable · local preferences unavailable',
};
const BUILT_IN: Pick<PageCopy, 'states' | 'unavailableLabel'> = {
  states: {
    denied: 'Access was denied for this read. No static metadata is shown and no cached fallback is used.',
    empty: 'No static metadata is available.',
    unavailable: 'The static metadata could not be read. No rows are shown.',
  },
  unavailableLabel: 'Unavailable · built-in metadata unavailable',
};

const COPY: Record<SettingsPaneId, PageCopy> = {
  general: { source: 'VetaOS local preferences', stateLabel: 'Local', ...LOCAL },
  appearance: { source: 'VetaOS local preferences', stateLabel: 'Local', age: 'current session', ...LOCAL },
  harnesses: {
    source: 'VetaOS built-in roster',
    stateLabel: 'Static list · not live status',
    states: {
      denied: 'Access was denied for this read. No harnesses are shown and no cached fallback is used.',
      empty: 'VetaOS built-in roster returned no harnesses.',
      unavailable: 'The built-in roster could not be read. No harnesses are shown.',
    },
    unavailableLabel: 'Unavailable · built-in roster unavailable',
  },
  stations: {
    source: 'VetaOS station registry and key list',
    stateLabel: 'Read from this build',
    states: {
      denied: 'Access was denied for this read. No stations and no keys are shown.',
      empty: 'The station registry returned no stations.',
      unavailable: 'The station registry could not be read. No stations and no keys are shown.',
    },
    unavailableLabel: 'Unavailable · station registry unavailable',
  },
  wallpaper: { source: 'VetaOS design tokens', stateLabel: 'Measured in this window', ...BUILT_IN },
  notifications: { source: 'VetaOS sound desk', stateLabel: 'Kept in this browser', ...BUILT_IN },
  privacy: { source: 'VetaOS built-in metadata', stateLabel: 'Read-only · not a preference', ...BUILT_IN },
  about: { source: 'VetaOS built-in notices', stateLabel: 'Read from this build', ...BUILT_IN },
  connections: {
    source: 'VetaOS source list',
    stateLabel: 'Times of this session',
    states: {
      denied: 'Access was denied for this read. No source is shown, and no old answer in its place.',
      empty: 'The source list is empty.',
      unavailable: 'The source list could not be read. No source is shown.',
    },
    unavailableLabel: 'Unavailable · source list unavailable',
  },
};

const NOTES = {
  wallpaper: 'The ground is flat. There is no picture, sky or planet behind the work, and nothing to choose.',
  notifications: 'No alert is built yet, so there is nothing to allow. Sounds are real: use the mixer.',
  privacy: 'Names and sizes only. The values stay in the browser and are not shown here.',
  about: 'The notices of the parts others made. No release number is read here.',
};

function normalizePage(raw: string | undefined): SettingsPaneId {
  const value = (raw ?? '').toLowerCase();
  return PAGES.find((page) => page.id === value)?.id ?? 'general';
}

function Groups({ page, onSelect }: { page: SettingsPaneId; onSelect: (id: SettingsPaneId) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[role="tab"]');
    if (!target) return;
    const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const index = tabs.indexOf(target);
    const to: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowRight: index + 1,
      ArrowUp: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: tabs.length - 1,
    };
    if (Object.hasOwn(to, event.key)) {
      event.preventDefault();
      tabs[(to[event.key]! + tabs.length) % tabs.length]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const next = PAGES[index];
      if (next) onSelect(next.id);
    }
  };
  return (
    <div
      className={styles.groups}
      role="tablist"
      aria-orientation="vertical"
      aria-label="Settings sections"
      data-testid="settings-tabs"
      onKeyDown={onKeyDown}
    >
      {SETTINGS_NAV.map((group) => (
        <div key={group.heading} className={styles.group} role="presentation">
          <span className={styles.groupName} aria-hidden="true">
            {group.heading}
          </span>
          {group.pages.map((item) => {
            const selected = item.id === page;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                className={styles.tab}
                data-testid={`settings-tab-${item.id}`}
                aria-selected={selected}
                aria-describedby={selected ? 'settings-page-about-line' : undefined}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelect(item.id)}
              >
                <span data-testid={`menubar-word-${item.id}`} aria-pressed={selected}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function SettingsStation({ isExiting = false, readState }: SettingsStationProps) {
  const { activeSubTabs, selectSubTab, leaveStation } = useStation();
  const page = normalizePage(activeSubTabs.settings);
  const meta = PAGES.find((candidate) => candidate.id === page)!;
  const copy = COPY[page];
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;

  const open = useMemo<NamedAction>(
    () => ({
      name: 'settings.open',
      label: (id) => `Open Settings, ${PAGES.find((item) => item.id === id)?.label ?? id}`,
      blocked: (id) => (PAGES.some((item) => item.id === id) ? null : 'Settings has no page with that name'),
      run: (id) => selectSubTab('settings', id),
    }),
    [selectSubTab],
  );
  useActions(useMemo(() => (isExiting ? [] : [open]), [open, isExiting]));
  const openConnections = useCallback(() => selectSubTab('settings', 'connections'), [selectSubTab]);

  useEffect(() => {
    if (isExiting) return;
    const anchorId = settingsPageAnchorId(page === 'connections' ? 'general' : page);
    selectSettings(anchorId);
    focusSettingsAnchor(anchorId);
  }, [isExiting, page]);

  useEffect(() => () => clearSettingsAnchor(), []);

  let body: ReactNode;
  if (dataState) {
    body = (
      <Panel
        className={styles.fault}
        title={meta.label}
        source={{ state: 'unknown', asOf: null, reason: 'Nothing was read' }}
      >
        <StationStateView
          state={dataState}
          source={copy.source}
          stateLabel={stationStateLabel(dataState, copy.unavailableLabel)}
          region={page}
          testId={`settings-${page}-state`}
          body={copy.states[dataState]}
        />
        {page === 'harnesses' && dataState !== 'empty' ? (
          <div className={styles.way}>
            <Btn action={open} arg="connections">
              Open Connections
            </Btn>
            <p>Opens Settings, Connections. This screen cannot change access.</p>
          </div>
        ) : null}
      </Panel>
    );
  } else {
    const pane: PaneProps = {
      page,
      title: meta.label,
      source: copy.source,
      stateLabel: copy.stateLabel,
      age: copy.age ?? null,
    };
    const panes: Record<SettingsPaneId, () => ReactNode> = {
      general: () => <General {...pane} />,
      appearance: () => <Appearance {...pane} />,
      harnesses: () => <Harnesses {...pane} onOpenConnections={openConnections} />,
      stations: () => <Keys {...pane} />,
      wallpaper: () => <Ground {...pane} note={NOTES.wallpaper} />,
      notifications: () => <Sound {...pane} note={NOTES.notifications} />,
      privacy: () => <Privacy {...pane} note={NOTES.privacy} />,
      about: () => <About {...pane} note={NOTES.about} />,
      connections: () => <Connections {...pane} />,
    };
    body = panes[page]();
  }

  return (
    <section
      className={styles.settingsRoot}
      data-testid="settings-station"
      data-p6b-station="settings"
      data-station-state={resolved}
      aria-label="Settings"
    >
      <header className={styles.head}>
        <button type="button" className={styles.back} data-testid="settings-back" aria-label="Back" onClick={leaveStation}>
          <span aria-hidden="true">←</span>
          <span>Back</span>
        </button>
        <h1 data-testid="settings-title">Settings</h1>
        <p id="settings-page-about-line">{meta.description}</p>
      </header>
      <Groups page={page} onSelect={(id) => pressAction(open.name, id)} />
      <div className={styles.body} data-testid="settings-body">
        {body}
      </div>
    </section>
  );
}
