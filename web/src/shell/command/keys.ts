import { ENGINE_TAB_ORDER, STATIONS, type EngineTabId, type StationId } from '../../data/shell';
import { MOD_KEY } from '../searchKey';
import { tabLabel } from './screens';

export interface KeyLine {
  keys: string;
  what: string;
  /** Kept for something that is not built: the key does nothing yet. */
  later?: true;
}

export interface KeyPlace {
  domain: StationId;
  tab: EngineTabId;
  subView?: 'workspaces' | 'workspace';
  previous: StationId;
}

const labelOf = (id: StationId) => STATIONS.find((station) => station.id === id)!.label;

/** The keys of the screen behind the sheet. hooks/useKeyboardShortcuts.ts answers them. */
export function screenKeys({ domain, tab, subView, previous }: KeyPlace): { title: string; lines: KeyLine[] } {
  if (domain === 'engine') {
    return {
      title: `Engine · ${tabLabel(tab)}`,
      lines: [
        ...ENGINE_TAB_ORDER.map((id, i) => ({
          keys: `${i + 1}`,
          what: id === tab ? `${tabLabel(id)} · you are here` : tabLabel(id),
        })),
        ...(tab === 'stream'
          ? [
              { keys: 'f, F', what: 'First failure, next failure' },
              { keys: 'p', what: 'Pause, and go on' },
              { keys: '/', what: 'Search the lines' },
            ]
          : []),
        { keys: '↑ ↓', what: 'Move between the tabs, when a tab has the focus' },
        { keys: 'Esc', what: subView === 'workspace' ? `Back to ${tabLabel('orbital')}` : `Back to ${labelOf(previous)}` },
      ],
    };
  }
  return {
    title: labelOf(domain),
    lines: [
      { keys: `1 to ${ENGINE_TAB_ORDER.length}`, what: 'Go to an Engine tab' },
      { keys: '↑ ↓', what: 'Move in the list that has the focus' },
      ...(domain === 'inbox' ? [{ keys: 'j k', what: 'Next or last thing that waits' }] : []),
      ...(domain === 'life' ? [] : [{ keys: 'Esc', what: 'Back to the last screen' }]),
    ],
  };
}

export const SHELL_KEYS: readonly KeyLine[] = [
  { keys: `${MOD_KEY}+K`, what: 'Search everything' },
  { keys: ':', what: 'Command line' },
  { keys: 'n', what: 'Next thing that needs you' },
  { keys: '?', what: 'The keys of this screen' },
  { keys: 'b', what: 'Go to Brief' },
  { keys: 'i', what: 'Go to Inbox' },
  { keys: `${MOD_KEY}+1 to 7`, what: 'Go to a station' },
  { keys: `${MOD_KEY}+J`, what: 'Open or close Veta' },
  { keys: `${MOD_KEY}+Space`, what: 'Ask Veta' },
  { keys: 'Esc', what: 'Close the top layer only' },
  { keys: 'm', what: 'Turn the sound off or on' },
  { keys: '.', what: 'Radial menu, not built yet', later: true },
];

/** The key that presses a named action. */
export const ACTION_KEYS: Record<string, string> = {
  'shell.search': `${MOD_KEY}+K`,
  'shell.command': ':',
  'shell.keys': '?',
  'needs.next': 'n',
  'veta.toggle': `${MOD_KEY}+J`,
  'shell.back': 'Esc',
};
