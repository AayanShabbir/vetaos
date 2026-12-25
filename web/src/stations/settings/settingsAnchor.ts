import { SETTINGS_NAV } from '../../settingsMetadata';

export type SettingsPageId =
  | 'general'
  | 'appearance'
  | 'harnesses'
  | 'stations'
  | 'wallpaper'
  | 'notifications'
  | 'privacy'
  | 'about';

export function settingsPageAnchorId(pageId: SettingsPageId): string {
  return `settings-page-${pageId}`;
}

export const SETTINGS_TAB_LABELS: Record<string, string> = Object.fromEntries(
  SETTINGS_NAV.flatMap((group) => group.pages)
    .filter((page) => page.id !== 'connections')
    .map((page) => [`settings-page-${page.id}`, page.label]),
);

/** Human-readable label for any Settings anchor id. */
export function settingsLabelForId(id: string): string {
  const mapped = SETTINGS_TAB_LABELS[id];
  if (mapped) return mapped;
  if (id.startsWith('settings-page-')) return SETTINGS_TAB_LABELS['settings-page-harnesses']!;
  const clean = id.replace(/^settings-/, '').replace(/-/g, ' ').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Settings';
}
