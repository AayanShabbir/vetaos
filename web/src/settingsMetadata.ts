import { SETTINGS_PAGES, SETTINGS_PAGE_GROUPS, type SettingsPageId } from './data/settings';

export type LegacySettingsPageId = Extract<
  SettingsPageId,
  'wallpaper' | 'notifications' | 'privacy' | 'about'
>;

// Allowlist: only these legacy row labels ship. Fixture values, footers, statuses, and
// removed vendor credits stay out of the projection.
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
    .map((row) => ({ id: row.id, label: row.label }));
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
  return `/${href.slice(2)}`;
})();

/** Shipped attribution verified in public/LICENSES/THIRD_PARTY.md and public/assets/harness-logos. */
export const SETTINGS_SHIPPED_ATTRIBUTION = '@lobehub/icons-static-svg · MIT';
