import { HARNESS_SPECS } from '../../data/harnesses';
import type { OpticsState } from '../../hooks/useOptics';
import type { PinDetail } from '../../shell/PlanetAnchorLayer';
import { lifeAnchor, type LifeBand, type LifeLatLon } from '../../shell/planetAnchor';

/** Physical Mercury reference constants (NASA Mercury Fact Sheet; static label values). */
export const MERCURY_FACTS = {
  orbitalDistance: '0.387 AU',
  eccentricity: '0.2056',
  inclination: '7.005°',
  orbitalPeriod: '87.969 d',
} as const;

export type SettingsPageId =
  | 'general'
  | 'appearance'
  | 'harnesses'
  | 'stations'
  | 'wallpaper'
  | 'notifications'
  | 'privacy'
  | 'about';

const SETTINGS_PAGES: readonly { id: SettingsPageId; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'harnesses', label: 'Harnesses' },
  { id: 'stations', label: 'Stations' },
  { id: 'wallpaper', label: 'Wallpaper' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'privacy', label: 'Privacy & Security' },
  { id: 'about', label: 'About' },
];

const PAGE_ROW_COUNTS: Record<SettingsPageId, number> = {
  general: 9,
  appearance: 10,
  harnesses: 0,
  stations: 7,
  wallpaper: 1,
  notifications: 6,
  privacy: 6,
  about: 9,
};

export const SETTINGS_TAB_LABELS: Record<string, string> = Object.fromEntries(
  SETTINGS_PAGES.map((p) => [`settings-page-${p.id}`, p.label]),
);

const PAGE_BANDS: Record<SettingsPageId, LifeBand> = {
  general: { lat0: 24, lat1: 48 },
  appearance: { lat0: 12, lat1: 30 },
  harnesses: { lat0: -4, lat1: 14 },
  stations: { lat0: -18, lat1: -2 },
  wallpaper: { lat0: -30, lat1: -14 },
  notifications: { lat0: -40, lat1: -24 },
  privacy: { lat0: -48, lat1: -32 },
  about: { lat0: -54, lat1: -38 },
};

export function settingsPageAnchorId(pageId: SettingsPageId): string {
  return `settings-page-${pageId}`;
}

export function settingsAnchorForId(id: string): LifeLatLon {
  if (id.startsWith('settings-page-')) {
    const raw = id.slice('settings-page-'.length) as SettingsPageId;
    const band = PAGE_BANDS[raw] ?? PAGE_BANDS.harnesses;
    return lifeAnchor(id, band);
  }
  return lifeAnchor(id, PAGE_BANDS.harnesses);
}

/** Human-readable label for any Settings anchor id. */
export function settingsLabelForId(id: string): string {
  const mapped = SETTINGS_TAB_LABELS[id];
  if (mapped) return mapped;
  if (id.startsWith('settings-page-')) {
    const raw = id.slice('settings-page-'.length) as SettingsPageId;
    return SETTINGS_TAB_LABELS[`settings-page-${raw}`] ?? 'Harnesses';
  }
  const clean = id.replace(/^settings-/, '').replace(/-/g, ' ').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Settings';
}

export function settingsPinDetail(pageId: SettingsPageId, optics: OpticsState): PinDetail {
  const rowCount = PAGE_ROW_COUNTS[pageId];
  if (pageId === 'harnesses') {
    return {
      badge: 'MERCURY',
      value: `${HARNESS_SPECS.length}/${HARNESS_SPECS.length} ON`,
      delta: optics.glass.toUpperCase(),
      tone: 'up',
    };
  }
  if (pageId === 'appearance') {
    return {
      badge: 'OPTICS',
      value: optics.glass.toUpperCase(),
      delta: optics.reducedMotion ? 'REDUCED' : 'ON',
      tone: optics.reducedMotion ? 'neutral' : 'up',
    };
  }
  return {
    badge: pageId.slice(0, 3).toUpperCase(),
    value: `${rowCount} ITEMS`,
    delta: optics.glass.toUpperCase(),
    tone: 'neutral',
  };
}
