import {
  SETTINGS_NAV_SECTIONS,
  SETTINGS_PAGES,
  SETTINGS_PAGE_GROUPS,
  type SettingsPageId,
} from './data/settings';
import { publicUrl } from './publicPath';

export type LegacySettingsPageId = Extract<
  SettingsPageId,
  'wallpaper' | 'notifications' | 'privacy' | 'about'
>;

// Allowlist: only these rows ship on the panes that had no controls of their own.
const ALLOWED_ROWS: Record<LegacySettingsPageId, readonly string[]> = {
  wallpaper: ['backdrop'],
  notifications: [
    'allow-notifications',
    'agent-updates',
    'task-activity',
    'sounds',
    'notification-style',
    'show-previews',
  ],
  privacy: [
    'analytics',
    'share-diagnostics',
    'local-data',
    'permissions',
    'security',
    'data-storage',
  ],
  about: ['open-source-licenses', 'grok-antigravity'],
};

export interface LegacySettingsRowMeta {
  id: string;
  label: string;
  /** What this build can say about it. */
  value: string;
}

export interface LegacySettingsPageMeta {
  id: LegacySettingsPageId;
  label: string;
  rows: readonly LegacySettingsRowMeta[];
}

const PAGE_BY_ID = new Map(SETTINGS_PAGES.map((page) => [page.id, page]));

export const LEGACY_SETTINGS_PAGES: readonly LegacySettingsPageMeta[] = (
  Object.keys(ALLOWED_ROWS) as LegacySettingsPageId[]
).map((id) => {
  const page = PAGE_BY_ID.get(id);
  const allowed = ALLOWED_ROWS[id];
  const rows = SETTINGS_PAGE_GROUPS[id]
    .flatMap((group) => group.rows)
    .filter((row) => allowed.includes(row.id))
    .map((row) => ({ id: row.id, label: row.label, value: row.control.text }));
  if (!page || rows.length !== allowed.length) {
    throw new Error(`Settings metadata projection mismatch for ${id}`);
  }
  return { id, label: page.label, rows };
});

/** Exact notice destination read from the legacy About link row (relative metadata). */
const SETTINGS_LICENSE_METADATA_HREF = (() => {
  const row = SETTINGS_PAGE_GROUPS.about
    .flatMap((group) => group.rows)
    .find((candidate) => candidate.id === 'open-source-licenses');
  if (!row || row.control.kind !== 'link') {
    throw new Error('Settings license link row missing');
  }
  return row.control.href;
})();

/** Root-relative notice path so the link resolves from the site root at any Settings URL depth. */
export const SETTINGS_LICENSE_HREF = (() => {
  const href = SETTINGS_LICENSE_METADATA_HREF;
  if (
    !href.startsWith('./') ||
    href.slice(2).includes('..') ||
    !href.slice(2).startsWith('LICENSES/') ||
    /[?#]/.test(href)
  ) {
    throw new Error(`Settings license link is not a shipped relative notice path: ${href}`);
  }
  return publicUrl(`/${href.slice(2)}`);
})();

/** Shipped attribution verified in public/LICENSES/THIRD_PARTY.md and public/assets/harness-logos. */
export const SETTINGS_SHIPPED_ATTRIBUTION = '@lobehub/icons-static-svg · MIT';

export type SettingsPaneId = SettingsPageId | 'connections';

export interface SettingsNavGroup {
  heading: string;
  pages: readonly { id: SettingsPaneId; label: string; description: string }[];
}

/** The groups at the left of Settings, in the order of the keys and of the command line. */
export const SETTINGS_NAV: readonly SettingsNavGroup[] = [
  ...SETTINGS_NAV_SECTIONS.map(({ heading, pageIds }) => ({
    heading,
    pages: pageIds.map((id) => {
      const { label, description } = PAGE_BY_ID.get(id)!;
      return { id, label, description };
    }),
  })),
  {
    heading: 'Data',
    pages: [
      { id: 'connections', label: 'Connections', description: 'What is connected, and when it last answered.' },
    ],
  },
];

/** The rows of a page that state a fact of this build, or of the desktop app when it is the one that asks. */
export const settingsFacts = (id: SettingsPageId, desktop = false): readonly LegacySettingsRowMeta[] =>
  SETTINGS_PAGE_GROUPS[id]
    .flatMap((group) => group.rows)
    .map(({ id: row, label, control }) => ({
      id: row,
      label,
      value: (desktop && control.kind === 'value' && control.desktop) || control.text,
    }));
