import {
  ENGINE_TAB_LABELS,
  ENGINE_TAB_ORDER,
  STATION_MENUS,
  STATIONS,
  type EngineTabId,
  type StationId,
  type SubTabStation,
} from '../../data/shell';
import { LEGACY_SETTINGS_PAGES } from '../../settingsMetadata';
import { MOD_KEY } from '../searchKey';
import { match } from './fuzzy';

export type Place =
  | { kind: 'station'; station: StationId }
  | { kind: 'section'; station: SubTabStation; section: string }
  | { kind: 'tab'; tab: EngineTabId }
  | { kind: 'workspace' };

export interface Screen {
  /** What is typed after `go`. */
  name: string;
  label: string;
  alias?: string;
  key?: string;
  settings?: boolean;
  place: Place;
}

const stationLabel = (id: StationId) => STATIONS.find((station) => station.id === id)!.label;

/** The name the tab's own heading uses. */
export const tabLabel = (tab: EngineTabId) => (tab === 'approval' ? 'Approval' : ENGINE_TAB_LABELS[tab]);

const sections = (station: SubTabStation, items: readonly { id: string; label: string }[]): Screen[] =>
  items.map(({ id, label }) => ({
    name: `${stationLabel(station)} ${label}`.toLowerCase(),
    label: `${stationLabel(station)} · ${label}`,
    settings: station === 'settings',
    place: { kind: 'section', station, section: id },
  }));

export const SCREENS: readonly Screen[] = [
  // In the order of the dock.
  ...STATIONS.map(({ id, label, shortcut }): Screen => ({
    name: id,
    label,
    key: /\d/.test(shortcut) ? `${MOD_KEY}+${shortcut}` : shortcut,
    place: { kind: 'station', station: id },
  })),
  ...ENGINE_TAB_ORDER.map((tab, i): Screen => ({
    name: tabLabel(tab).toLowerCase(),
    label: `Engine · ${tabLabel(tab)}`,
    // The Topology was called the Map, and its address still says so.
    alias: tab === 'orbital' ? 'Map' : ENGINE_TAB_LABELS[tab],
    key: `${i + 1}`,
    place: { kind: 'tab', tab },
  })),
  { name: 'workspace', label: 'Engine · Workspace', place: { kind: 'workspace' } },
  ...(['life', 'school', 'fitness', 'money', 'knowledge'] as const).flatMap((id) => sections(id, STATION_MENUS[id])),
  ...sections('settings', [
    ...STATION_MENUS.settings,
    ...LEGACY_SETTINGS_PAGES,
    { id: 'connections', label: 'Connections' },
  ]),
];

/** An exact name first, then the closest one. */
export function findScreen(text: string): Screen | null {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return null;
  const exact = SCREENS.find((screen) => screen.name === wanted || screen.alias?.toLowerCase() === wanted);
  if (exact) return exact;
  let best: { screen: Screen; score: number } | null = null;
  for (const screen of SCREENS) {
    const score = match(wanted, screen.name)?.score;
    if (score !== undefined && (!best || score > best.score)) best = { screen, score };
  }
  return best?.screen ?? null;
}
