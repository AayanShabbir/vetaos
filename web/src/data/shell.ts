import { STATION_COLORS } from '../tokens/palette';

export type StationId =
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

export const STATIONS: readonly StationMeta[] = [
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

export const STATION_MENUS: Record<StationId, readonly MenuWordItem[]> = {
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
    { id: 'trends', label: 'Trends' },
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
    { id: 'stations', label: 'Stations' },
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
  life: ['Triage all urgent tasks', 'Open School Brightspace', 'Focus Lumbar EDITH zone'],
  school: [
    'Switch Brightspace to PHYS 131',
    'Switch Brightspace to CHEM 107',
    'Send urgent coursework to Life Spine',
  ],
  fitness: ['Focus Lumbar (72% caution)', 'Log +40g Protein', 'Sync Hevy routines'],
  money: ['Mass organize Money Long Bias', 'Check Papertrade :8768 & $5 cap', 'Open Life Spine'],
  knowledge: [
    'Switch to Knowledge Graph :8094',
    'Switch to Abilities :8092',
    'Open Olympus Console',
  ],
  engine: ['Show Pipelines DAG', 'Inspect Fleet harnesses', 'Go back to Life Spine'],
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
