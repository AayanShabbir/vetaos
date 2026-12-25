import { STATION_COLORS } from '../tokens/palette';

export type StationId =
  | 'brief'
  | 'inbox'
  | 'life'
  | 'school'
  | 'fitness'
  | 'money'
  | 'knowledge'
  | 'engine'
  | 'settings';

export type AppleStationId = Exclude<StationId, 'engine'>;

export type EngineTabId =
  | 'orbital'
  | 'pipelines'
  | 'plan'
  | 'fleet'
  | 'overview'
  | 'system'
  | 'approval'
  | 'stream'
  | 'github';

export type SubTabStation = 'life' | 'school' | 'fitness' | 'money' | 'knowledge' | 'settings';

/** The stations of the keys Ctrl+1 to 7. Brief and Inbox have a key of their own, so these stay where they are. */
export const DOMAIN_ORDER: readonly StationId[] = [
  'life',
  'school',
  'fitness',
  'money',
  'knowledge',
  'engine',
  'settings',
];

export const ENGINE_TAB_ORDER: readonly EngineTabId[] = [
  'overview',
  'plan',
  'pipelines',
  'approval',
  'orbital',
  'fleet',
  'system',
  // Last, so that the keys 1 to 7 stay where they are.
  'stream',
  'github',
];

export const PILLAR_DOMAINS: readonly StationId[] = ['life', 'school', 'fitness', 'money'];

export interface StationMeta {
  id: StationId;
  label: string;
  shortcut: string;
  color: string;
}

/** In the order of the dock. */
export const STATIONS: readonly StationMeta[] = [
  { id: 'brief', label: 'Brief', shortcut: 'b', color: STATION_COLORS.brief },
  { id: 'inbox', label: 'Inbox', shortcut: 'i', color: STATION_COLORS.inbox },
  { id: 'life', label: 'Life', shortcut: '1', color: STATION_COLORS.life },
  { id: 'school', label: 'School', shortcut: '2', color: STATION_COLORS.school },
  { id: 'fitness', label: 'Fitness', shortcut: '3', color: STATION_COLORS.fitness },
  { id: 'money', label: 'Money', shortcut: '4', color: STATION_COLORS.money },
  { id: 'knowledge', label: 'Knowledge', shortcut: '5', color: STATION_COLORS.knowledge },
  { id: 'engine', label: 'Engine', shortcut: '6', color: STATION_COLORS.engine },
  { id: 'settings', label: 'Settings', shortcut: '7', color: STATION_COLORS.settings },
];

export interface MenuWordItem {
  id: string;
  label: string;
}

/** False for a station that is one screen without sections. */
export const hasPanes = (station: StationId): station is SubTabStation => station in DEFAULT_SUB_TABS;

export const STATION_MENUS: Record<SubTabStation | 'engine', readonly MenuWordItem[]> = {
  life: [
    { id: 'today', label: 'Today' },
    { id: 'week', label: 'Week' },
    { id: 'goals', label: 'Goals' },
  ],
  school: [
    { id: 'board', label: 'Board' },
    { id: 'calendar', label: 'Calendar' },
    { id: 'courses', label: 'Courses' },
  ],
  fitness: [
    { id: 'summary', label: 'Summary' },
    { id: 'workouts', label: 'Workouts' },
    { id: 'trends', label: 'Diagnostics' },
  ],
  money: [
    { id: 'stocks', label: 'Stocks' },
    { id: 'budget', label: 'Budget' },
    { id: 'paper', label: 'Paper trade' },
  ],
  knowledge: [
    { id: 'graph', label: 'Graph' },
    { id: 'outline', label: 'Outline' },
    { id: 'properties', label: 'Properties' },
  ],
  settings: [
    { id: 'general', label: 'General' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'harnesses', label: 'Harnesses' },
    { id: 'stations', label: 'Stations & keys' },
  ],
  engine: [
    { id: 'orbital', label: 'Topology' },
    { id: 'pipelines', label: 'Pipelines' },
    { id: 'plan', label: 'Plan' },
    { id: 'fleet', label: 'Fleet' },
    { id: 'overview', label: 'Overview' },
    { id: 'system', label: 'System' },
    { id: 'stream', label: 'Stream' },
    { id: 'github', label: 'GitHub' },
  ],
};

export type WindowTabStation = 'life' | 'school' | 'fitness' | 'money';

export const STATION_WINDOW_TABS: Record<
  WindowTabStation,
  {
    ariaLabel: string;
    defaultTab: string;
    tabs: readonly MenuWordItem[];
  }
> = {
  life: {
    ariaLabel: 'Life sections',
    defaultTab: 'today',
    tabs: STATION_MENUS.life,
  },
  school: {
    ariaLabel: 'School sections',
    defaultTab: 'board',
    tabs: STATION_MENUS.school,
  },
  fitness: {
    ariaLabel: 'Fitness sections',
    defaultTab: 'summary',
    tabs: STATION_MENUS.fitness,
  },
  money: {
    ariaLabel: 'Money sections',
    defaultTab: 'stocks',
    tabs: STATION_MENUS.money,
  },
};

export const SPOTLIGHT_ASKS: Record<StationId, readonly [string, string, string]> = {
  brief: ['What should I do first?', 'What changed since my last visit?', 'What can wait until tomorrow?'],
  inbox: ['Which answer lets the most work go on?', 'What has waited longest?', 'What can I decide in a minute?'],
  life: ['What is late today?', 'Open School', 'Which muscles are recovered?'],
  school: [
    'What is due this week?',
    'Show the week of TIDE-101',
    'Send late coursework to Life',
  ],
  fitness: ['Which muscle carries the most strain?', 'Log 40 g protein', 'What should I train next?'],
  money: ['What changed in my stocks today?', 'Is the budget on track?', 'Open Paper trade'],
  knowledge: [
    'Which notes link to this one?',
    'Open the outline',
    'Find notes with no links',
  ],
  engine: ['What needs me?', 'Which tool should do this?', 'Open Pipelines'],
  settings: ['Open Life', 'Open Engine', 'Ask about this station'],
};

export const ENGINE_ROUTE_MAP: Record<EngineTabId, string> = {
  orbital: '/engine/map',
  pipelines: '/engine/pipelines',
  plan: '/engine/plan',
  fleet: '/engine/fleet',
  overview: '/engine/overview',
  system: '/engine/system',
  approval: '/engine/approval',
  stream: '/engine/stream',
  github: '/engine/github',
};

export const ENGINE_TAB_LABELS: Record<EngineTabId, string> = {
  orbital: 'Topology',
  pipelines: 'Pipelines',
  plan: 'Plan',
  fleet: 'Fleet',
  overview: 'Overview',
  system: 'System',
  approval: 'Run and approval',
  stream: 'Stream',
  github: 'GitHub',
};

export const STATION_ROUTE_MAP: Record<AppleStationId, string> = {
  brief: '/brief',
  inbox: '/inbox',
  life: '/life',
  school: '/school',
  fitness: '/fitness',
  money: '/money',
  knowledge: '/knowledge',
  settings: '/settings',
};

export const DEFAULT_SUB_TABS: Record<SubTabStation, string> = {
  life: 'today',
  school: 'board',
  fitness: 'summary',
  money: 'stocks',
  knowledge: 'graph',
  settings: 'harnesses',
};
