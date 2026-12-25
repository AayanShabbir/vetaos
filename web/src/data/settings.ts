import { HARNESS_SPECS, type HarnessSpec } from './harnesses';
import { ENGINE_ROUTE_MAP, STATION_ROUTE_MAP, STATIONS } from './shell';

export type SettingsPageId =
  | 'general'
  | 'appearance'
  | 'harnesses'
  | 'stations'
  | 'wallpaper'
  | 'notifications'
  | 'privacy'
  | 'about';

export interface SettingsPageMeta {
  id: SettingsPageId;
  label: string;
  description: string;
}

export interface SettingsNavSection {
  heading: 'You' | 'Deck' | 'This device';
  pageIds: readonly SettingsPageId[];
}

export type SettingsRowControl =
  /** `desktop`: what is true instead in the desktop app, which also writes files. */
  | { kind: 'value'; text: string; desktop?: string }
  | { kind: 'link'; text: string; href: string };

export interface SettingsRowSpec {
  id: string;
  label: string;
  harness?: HarnessSpec;
  control: SettingsRowControl;
}

export interface SettingsGroupSpec {
  id: string;
  rows: readonly SettingsRowSpec[];
}

export const SETTINGS_PAGES: readonly SettingsPageMeta[] = [
  { id: 'general', label: 'General', description: 'Your name, and how the app starts.' },
  { id: 'appearance', label: 'Appearance', description: 'Theme, contrast, motion and effects.' },
  { id: 'harnesses', label: 'Harnesses', description: 'The AI agents in the built-in roster.' },
  { id: 'stations', label: 'Stations & keys', description: 'Where each station is, and what each key does.' },
  { id: 'wallpaper', label: 'Wallpaper', description: 'The flat ground, and how well text reads on it.' },
  { id: 'notifications', label: 'Notifications & sound', description: 'The sound mixer. Alerts are not built yet.' },
  { id: 'privacy', label: 'Privacy & Security', description: 'What is kept for VetaOS, where, and until when.' },
  { id: 'about', label: 'About', description: 'What it is built from, and the notices.' },
] as const;

export const SETTINGS_NAV_SECTIONS: readonly SettingsNavSection[] = [
  { heading: 'You', pageIds: ['general', 'appearance'] },
  { heading: 'Deck', pageIds: ['harnesses', 'stations', 'wallpaper'] },
  { heading: 'This device', pageIds: ['notifications', 'privacy', 'about'] },
] as const;

/** The stations of the shell, in the order of their keys, with the address of each. */
export const SETTINGS_STATION_ITEMS: readonly { label: string; route: string }[] = STATIONS.map(({ id, label }) => ({
  label,
  route: id === 'engine' ? ENGINE_ROUTE_MAP.overview : STATION_ROUTE_MAP[id],
}));

export function isSettingsPageId(value: string): value is SettingsPageId {
  return SETTINGS_PAGES.some((p) => p.id === value);
}

export function getSettingsPageMeta(id: SettingsPageId): SettingsPageMeta {
  return SETTINGS_PAGES.find((p) => p.id === id) ?? SETTINGS_PAGES[2]!;
}

const notBuilt = (id: string, label: string): SettingsRowSpec => ({
  id,
  label,
  control: { kind: 'value', text: 'Not built' },
});

/** Facts about this build. A preference with a real control is not here: its control shows the value. */
export const SETTINGS_PAGE_GROUPS: Record<SettingsPageId, readonly SettingsGroupSpec[]> = {
  general: [
    {
      id: 'general-start',
      rows: [
        { id: 'default-station', label: 'First screen', control: { kind: 'value', text: 'Life' } },
        { id: 'language', label: 'Language', control: { kind: 'value', text: 'English' } },
        notBuilt('launch-login', 'Launch at login'),
      ],
    },
  ],
  // Theme, contrast, motion and effects have controls.
  appearance: [],
  harnesses: [
    {
      id: 'harnesses-fleet',
      rows: HARNESS_SPECS.map((harness) => ({
        id: `harness-${harness.id}`,
        label: harness.name,
        harness,
        control: { kind: 'value', text: 'Not yet probed' },
      })),
    },
  ],
  stations: [
    {
      id: 'stations-list',
      rows: SETTINGS_STATION_ITEMS.map((item) => ({
        id: `station-${item.label.toLowerCase()}`,
        label: item.label,
        control: { kind: 'value', text: item.route },
      })),
    },
  ],
  wallpaper: [
    {
      id: 'wallpaper-main',
      rows: [{ id: 'backdrop', label: 'Backdrop', control: { kind: 'value', text: 'None, flat ground' } }],
    },
  ],
  notifications: [
    {
      id: 'notifications-toggles',
      rows: [
        notBuilt('allow-notifications', 'Allow notifications'),
        notBuilt('agent-updates', 'Agent updates'),
        notBuilt('task-activity', 'Task activity'),
        { id: 'sounds', label: 'Sounds', control: { kind: 'value', text: 'Set in the mixer' } },
        notBuilt('notification-style', 'Notification style'),
        notBuilt('show-previews', 'Show previews'),
      ],
    },
  ],
  privacy: [
    {
      id: 'privacy-telemetry',
      rows: [
        { id: 'analytics', label: 'Analytics', control: { kind: 'value', text: 'Not built in' } },
        { id: 'share-diagnostics', label: 'Share diagnostic information', control: { kind: 'value', text: 'Not built in' } },
        { id: 'local-data', label: 'Local data', control: { kind: 'value', text: 'Choices, in this browser' } },
        notBuilt('permissions', 'Permissions'),
        notBuilt('security', 'Security'),
        {
          id: 'data-storage',
          label: 'Data storage',
          control: { kind: 'value', text: 'In this browser', desktop: 'This browser and an app file' },
        },
      ],
    },
  ],
  about: [
    {
      id: 'about-licenses',
      rows: [
        {
          id: 'open-source-licenses',
          label: 'Open-source licenses',
          control: { kind: 'link', text: 'View third-party notices', href: './LICENSES/THIRD_PARTY.md' },
        },
        {
          id: 'grok-antigravity',
          label: 'Grok and AGY marks',
          control: { kind: 'value', text: '@lobehub/icons-static-svg · MIT' },
        },
      ],
    },
  ],
};
