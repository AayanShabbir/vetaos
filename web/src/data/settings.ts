import { HARNESS_SPECS, type HarnessSpec } from './harnesses';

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
  chipColorToken: string;
  iconPath: string;
  description: string;
}

export interface SettingsNavSection {
  heading: 'Account' | 'VetaOS' | 'System';
  pageIds: readonly SettingsPageId[];
}

export type SettingsRowControl =
  | { kind: 'value'; text: string }
  | { kind: 'controls-value'; text: string }
  | { kind: 'switch'; ariaLabel: string; opticKey: 'reducedMotion' | 'reduceTransparency' }
  | { kind: 'link'; text: string; href: string };

export type SettingsRowIcon =
  | { kind: 'orb'; harness: HarnessSpec }
  | { kind: 'chip'; colorToken: string; path: string };

export interface SettingsRowSpec {
  id: string;
  label: string;
  subtitle?: string;
  icon?: SettingsRowIcon;
  control: SettingsRowControl;
}

export interface SettingsGroupSpec {
  id: string;
  extraClass?: 'settings-extra' | 'settings-limits';
  rows: readonly SettingsRowSpec[];
  footer: string;
}

export const SETTINGS_PAGES: readonly SettingsPageMeta[] = [
  {
    id: 'general',
    label: 'General',
    chipColorToken: 'var(--apple-settings-chip-gray)',
    iconPath:
      'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
    description: 'Choose how VetaOS opens and displays information.',
  },
  {
    id: 'appearance',
    label: 'Appearance',
    chipColorToken: 'var(--apple-system-blue)',
    iconPath:
      'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    description: 'Adjust the appearance of your workspace.',
  },
  {
    id: 'harnesses',
    label: 'Harnesses',
    chipColorToken: 'var(--apple-settings-chip-cyan)',
    iconPath: 'm3 8 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 16l9 5 9-5',
    description: 'Manage the AI agents available in your harnesses.',
  },
  {
    id: 'stations',
    label: 'Stations',
    chipColorToken: 'var(--apple-system-purple)',
    iconPath: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    description: 'Choose which stations appear in your workspace.',
  },
  {
    id: 'wallpaper',
    label: 'Wallpaper',
    chipColorToken: 'var(--apple-settings-chip-mint)',
    iconPath: 'M3 5h18v14H3zM4 17l5-5 3 3 3-4 5 6M8 9h.01',
    description: 'View the backdrop used behind your stations.',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    chipColorToken: 'var(--apple-system-red)',
    iconPath: 'M6 17h12l-1.5-2V10a4.5 4.5 0 0 0-9 0v5L6 17Zm4 2a2 2 0 0 0 4 0',
    description: 'Choose which updates appear in VetaOS.',
  },
  {
    id: 'privacy',
    label: 'Privacy & Security',
    chipColorToken: 'var(--apple-system-blue)',
    iconPath:
      'M12 3 19 6v5c0 4-2.7 7.5-7 10-4.3-2.5-7-6-7-10V6l7-3Zm-2 9 1.5 1.5L15 10',
    description: 'Review privacy and security preferences.',
  },
  {
    id: 'about',
    label: 'About',
    chipColorToken: 'var(--apple-settings-chip-gray)',
    iconPath: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8h.01',
    description: 'Information about this version of VetaOS.',
  },
] as const;

export const SETTINGS_NAV_SECTIONS: readonly SettingsNavSection[] = [
  { heading: 'Account', pageIds: ['general', 'appearance'] },
  { heading: 'VetaOS', pageIds: ['harnesses', 'stations', 'wallpaper'] },
  { heading: 'System', pageIds: ['notifications', 'privacy', 'about'] },
] as const;

export const SETTINGS_STATION_GLYPH = 'M4 5h16v14H4zM4 10h16';

export const SETTINGS_STATION_ITEMS: readonly {
  label: string;
  chipColorToken: string;
}[] = [
  { label: 'Life', chipColorToken: 'var(--apple-system-blue)' },
  { label: 'School', chipColorToken: 'var(--apple-system-orange)' },
  { label: 'Fitness', chipColorToken: 'var(--apple-system-pink)' },
  { label: 'Money', chipColorToken: 'var(--apple-system-green)' },
  { label: 'Knowledge', chipColorToken: 'var(--apple-system-purple)' },
  { label: 'Engine', chipColorToken: 'var(--apple-system-teal)' },
  { label: 'Settings', chipColorToken: 'var(--apple-settings-chip-gray)' },
] as const;

export function isSettingsPageId(value: string): value is SettingsPageId {
  return SETTINGS_PAGES.some((p) => p.id === value);
}

export function getSettingsPageMeta(id: SettingsPageId): SettingsPageMeta {
  return SETTINGS_PAGES.find((p) => p.id === id) ?? SETTINGS_PAGES[2]!;
}

const DEFAULT_MODEL =
  Array.from(new Set(HARNESS_SPECS.map((h) => h.model)))[0] ?? '—';

export const SETTINGS_PAGE_GROUPS: Record<SettingsPageId, readonly SettingsGroupSpec[]> = {
  harnesses: [
    {
      id: 'harnesses-fleet',
      rows: HARNESS_SPECS.map((h) => ({
        id: `harness-${h.id}`,
        label: h.name,
        subtitle: h.model && !/unavail/i.test(h.model) ? h.model : '—',
        icon: { kind: 'orb', harness: h },
        control: { kind: 'value', text: 'On' },
      })),
      footer: 'Harness availability is shown for this workspace.',
    },
    {
      id: 'harnesses-defaults',
      rows: [
        { id: 'default-model', label: 'Default model', control: { kind: 'value', text: DEFAULT_MODEL } },
        { id: 'max-parallel', label: 'Max parallel agents', control: { kind: 'value', text: '4' } },
      ],
      footer: '',
    },
    {
      id: 'harnesses-limits',
      extraClass: 'settings-limits',
      rows: [
        { id: 'max-runtime', label: 'Max runtime per task', control: { kind: 'value', text: '30 minutes' } },
        { id: 'concurrent-tools', label: 'Concurrent tool calls', control: { kind: 'value', text: '4' } },
        { id: 'auto-retry', label: 'Auto-retry on 429', control: { kind: 'value', text: 'Off' } },
      ],
      footer: 'Current agent limits.',
    },
  ],
  general: [
    {
      id: 'general-prefs',
      rows: [
        { id: 'launch-login', label: 'Launch at login', control: { kind: 'value', text: 'Off' } },
        { id: 'default-station', label: 'Default station', control: { kind: 'value', text: 'Life' } },
        { id: 'language', label: 'Language', control: { kind: 'value', text: 'English' } },
        { id: 'time-format', label: 'Time format', control: { kind: 'value', text: '12h' } },
      ],
      footer: 'Current workspace preferences.',
    },
    {
      id: 'general-account',
      rows: [
        { id: 'account', label: 'Account', control: { kind: 'value', text: 'Aayan' } },
        { id: 'startup', label: 'Startup', control: { kind: 'value', text: 'Life' } },
      ],
      footer: 'Choose the station and language you prefer when opening VetaOS.',
    },
    {
      id: 'general-extra',
      extraClass: 'settings-extra',
      rows: [
        { id: 'open-links', label: 'Open links', control: { kind: 'value', text: 'Default browser' } },
        { id: 'confirm-close', label: 'Confirm before closing', control: { kind: 'value', text: 'On' } },
        { id: 'restore-station', label: 'Restore previous station', control: { kind: 'value', text: 'Off' } },
      ],
      footer: 'Current workspace settings.',
    },
  ],
  appearance: [
    {
      id: 'appearance-main',
      rows: [
        { id: 'theme', label: 'Theme', control: { kind: 'value', text: 'Dark' } },
        { id: 'glass-intensity', label: 'Glass intensity', control: { kind: 'value', text: '65%' } },
        {
          id: 'reduce-motion',
          label: 'Reduce motion',
          control: { kind: 'switch', ariaLabel: 'Reduce motion', opticKey: 'reducedMotion' },
        },
        {
          id: 'reduce-transparency',
          label: 'Reduce transparency',
          control: {
            kind: 'switch',
            ariaLabel: 'Reduce transparency',
            opticKey: 'reduceTransparency',
          },
        },
        { id: 'accent-color', label: 'Accent color', control: { kind: 'value', text: 'Blue' } },
      ],
      footer: 'Reduce motion and transparency apply to VetaOS.',
    },
    {
      id: 'appearance-window',
      rows: [
        { id: 'window-style', label: 'Window style', control: { kind: 'value', text: 'Glass' } },
        { id: 'color-scheme', label: 'Color scheme', control: { kind: 'value', text: 'System colors' } },
      ],
      footer: 'The dark appearance keeps station content legible over the space backdrop.',
    },
    {
      id: 'appearance-extra',
      extraClass: 'settings-extra',
      rows: [
        { id: 'sidebar-size', label: 'Sidebar size', control: { kind: 'value', text: 'Medium' } },
        { id: 'station-labels', label: 'Show station labels', control: { kind: 'value', text: 'On' } },
        { id: 'increase-contrast', label: 'Increase contrast', control: { kind: 'value', text: 'Off' } },
      ],
      footer: 'Current workspace settings.',
    },
  ],
  stations: [
    {
      id: 'stations-list',
      rows: SETTINGS_STATION_ITEMS.map((item) => ({
        id: `station-${item.label.toLowerCase()}`,
        label: item.label,
        icon: {
          kind: 'chip',
          colorToken: item.chipColorToken,
          path: SETTINGS_STATION_GLYPH,
        },
        control: { kind: 'controls-value', text: 'Visible' },
      })),
      footer: 'Stations available in the left rail.',
    },
  ],
  wallpaper: [
    {
      id: 'wallpaper-main',
      rows: [
        { id: 'backdrop', label: 'Backdrop', control: { kind: 'value', text: 'Solar system' } },
      ],
      footer: 'Interactive 3D solar system backdrop focused per station; Engine tabs keep the Earth.',
    },
  ],
  notifications: [
    {
      id: 'notifications-toggles',
      rows: [
        { id: 'allow-notifications', label: 'Allow notifications', control: { kind: 'value', text: 'On' } },
        { id: 'agent-updates', label: 'Agent updates', control: { kind: 'value', text: 'On' } },
        { id: 'task-activity', label: 'Task activity', control: { kind: 'value', text: 'On' } },
        { id: 'sounds', label: 'Sounds', control: { kind: 'value', text: 'Off' } },
      ],
      footer: 'Notification preferences.',
    },
    {
      id: 'notifications-style',
      rows: [
        { id: 'notification-style', label: 'Notification style', control: { kind: 'value', text: 'Banners' } },
        { id: 'show-previews', label: 'Show previews', control: { kind: 'value', text: 'When unlocked' } },
      ],
      footer: 'Choose how updates would appear while you work.',
    },
  ],
  privacy: [
    {
      id: 'privacy-telemetry',
      rows: [
        { id: 'analytics', label: 'Analytics', control: { kind: 'value', text: 'Off' } },
        {
          id: 'share-diagnostics',
          label: 'Share diagnostic information',
          control: { kind: 'value', text: 'Off' },
        },
        { id: 'local-data', label: 'Local data', control: { kind: 'value', text: 'On this device' } },
      ],
      footer: 'No analytics service is connected here.',
    },
    {
      id: 'privacy-access',
      rows: [
        { id: 'permissions', label: 'Permissions', control: { kind: 'value', text: 'Review' } },
        { id: 'security', label: 'Security', control: { kind: 'value', text: 'Review' } },
        { id: 'data-storage', label: 'Data storage', control: { kind: 'value', text: 'Local' } },
      ],
      footer: 'Review access and data handling for your VetaOS workspace.',
    },
  ],
  about: [
    {
      id: 'about-version',
      rows: [
        { id: 'version', label: 'Version', control: { kind: 'value', text: 'VetaOS' } },
        { id: 'platform', label: 'Platform', control: { kind: 'value', text: 'Web' } },
      ],
      footer: 'VetaOS brings your stations and harnesses together in one workspace.',
    },
    {
      id: 'about-licenses',
      rows: [
        {
          id: 'open-source-licenses',
          label: 'Open-source licenses',
          control: { kind: 'link', text: 'View licenses  ›', href: './LICENSES/THIRD_PARTY.md' },
        },
        {
          id: 'dock-menubar',
          label: 'Dock and menu bar',
          control: { kind: 'value', text: 'PuruVJ/macos-web · MIT' },
        },
        {
          id: 'liquid-glass',
          label: 'Liquid glass',
          control: { kind: 'value', text: 'rdev/liquid-glass-react · MIT' },
        },
        {
          id: 'grok-antigravity',
          label: 'Grok and AGY marks',
          control: { kind: 'value', text: 'lobehub/lobe-icons · MIT' },
        },
      ],
      footer: 'Third-party components and their licenses are included with the project.',
    },
    {
      id: 'about-extra',
      extraClass: 'settings-extra',
      rows: [
        { id: 'workspace', label: 'Workspace', control: { kind: 'value', text: 'VetaOS' } },
        { id: 'runtime', label: 'Runtime', control: { kind: 'value', text: 'Browser' } },
        { id: 'preferences', label: 'Preferences', control: { kind: 'value', text: 'Local' } },
      ],
      footer: 'Current workspace settings.',
    },
  ],
};
