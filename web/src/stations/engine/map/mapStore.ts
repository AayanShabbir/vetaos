import { useSyncExternalStore } from 'react';
import type { SpriteState } from '../../../components/HarnessSprite';
import type { LatLon } from './globe';

/**
 * EXAMPLE DATA. The screen shows an "Example data" mark while this feeds it.
 * Real runs replace EXAMPLE_RUNS once the look is approved; the shapes stay.
 */
export type ToolId = 'claude' | 'codex' | 'deepseek';
export type RunState = 'working' | 'needs' | 'done' | 'failed' | 'stopped';

export interface MapTool {
  id: ToolId;
  name: string;
  city: string;
  timeZone: string;
  place: LatLon;
}

export interface MapRun {
  id: string;
  tool: ToolId;
  title: string;
  /** Run that handed this one over. */
  parent?: string;
  state: RunState;
  startedAt: number;
  endedAt?: number;
  /** What it is doing, or how it ended, in one short line. */
  note: string;
  step?: readonly [number, number];
}

export interface MapState {
  runs: readonly MapRun[];
  selectedRunId: string;
  /** False until something is picked: the planet then frames all open work. */
  focused: boolean;
  /** Goes up on every pick, so picking the same thing again still turns the planet back to it. */
  turn: number;
  /** The planet was dragged since the last pick. */
  moved: boolean;
  /** Run waiting for the second press that really stops it. */
  confirmStop: string | null;
  /** Last change, in one sentence, for screen readers. */
  news: string;
}

// City of each maker's public head office. It is not where the model runs.
export const MAP_TOOLS: readonly MapTool[] = [
  { id: 'claude', name: 'Claude', city: 'San Francisco', timeZone: 'America/Los_Angeles', place: { lat: 37.79, lon: -122.4 } },
  { id: 'codex', name: 'Codex', city: 'San Francisco', timeZone: 'America/Los_Angeles', place: { lat: 37.77, lon: -122.39 } },
  { id: 'deepseek', name: 'DeepSeek', city: 'Hangzhou', timeZone: 'Asia/Shanghai', place: { lat: 30.27, lon: 120.16 } },
];

export const RUN_WORD: Record<RunState, string> = {
  working: 'Working',
  needs: 'Needs you',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

const MIN = 60_000;

export function exampleState(now: number): MapState {
  const at = (minutesAgo: number) => now - minutesAgo * MIN;
  return {
    selectedRunId: 'fix',
    focused: false,
    turn: 0,
    moved: false,
    confirmStop: null,
    news: '',
    runs: [
      { id: 'tidy', tool: 'claude', title: 'Tidy the build scripts', state: 'done', startedAt: at(212), endedAt: at(158), note: '4 files changed' },
      { id: 'compare', tool: 'deepseek', title: 'Compare two log tools', state: 'done', startedAt: at(186), endedAt: at(131), note: 'Summary ready' },
      { id: 'review', tool: 'codex', title: 'Review the build scripts', parent: 'tidy', state: 'failed', startedAt: at(150), endedAt: at(112), note: '2 checks failed' },
      { id: 'plan', tool: 'claude', title: 'Plan the login fix', state: 'done', startedAt: at(104), endedAt: at(66), note: 'Plan approved' },
      { id: 'fix', tool: 'claude', title: 'Fix the login page', state: 'working', startedAt: at(58), note: 'Writing the fix', step: [3, 5] },
      { id: 'logs', tool: 'deepseek', title: 'Read the login logs', parent: 'fix', state: 'working', startedAt: at(34), note: '1,240 of 3,000 lines', step: [2, 4] },
      { id: 'check', tool: 'codex', title: 'Check the login fix', parent: 'fix', state: 'needs', startedAt: at(21), note: 'Wants to run the tests', step: [1, 3] },
    ],
  };
}

let state = exampleState(Date.now());
const listeners = new Set<() => void>();

function set(next: MapState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getMap = () => state;
export const useMap = () => useSyncExternalStore(subscribe, getMap);
export const resetMap = (now = Date.now()) => set(exampleState(now));

export const isOpen = (run: MapRun) => run.state === 'working' || run.state === 'needs';
export const toolOf = (id: ToolId) => MAP_TOOLS.find((tool) => tool.id === id)!;
export const findRun = (map: MapState, id: string) => map.runs.find((run) => run.id === id);

/** The run a tool is known by now: open work first, then the latest. */
export function currentRun(map: MapState, tool: ToolId): MapRun | undefined {
  const own = map.runs.filter((run) => run.tool === tool).sort((a, b) => b.startedAt - a.startedAt);
  return own.find(isOpen) ?? own[0];
}

export function toolState(map: MapState, tool: ToolId): SpriteState {
  const run = currentRun(map, tool);
  if (run?.state === 'needs') return 'attention';
  if (run?.state === 'working') return 'working';
  return run?.state === 'stopped' ? 'offline' : 'idle';
}

export const TOOL_WORD: Record<SpriteState, string> = {
  working: 'Working',
  attention: 'Needs you',
  idle: 'Idle',
  offline: 'Stopped',
};

/** The word for a tool. A failed run must not hide behind "Idle". */
export const toolWord = (map: MapState, tool: ToolId) =>
  currentRun(map, tool)?.state === 'failed' ? RUN_WORD.failed : TOOL_WORD[toolState(map, tool)];

/** The run and everything it handed over, at any depth. */
export function branchOf(map: MapState, id: string): MapRun[] {
  const run = findRun(map, id);
  if (!run) return [];
  return [run, ...map.runs.filter((item) => item.parent === id).flatMap((item) => branchOf(map, item.id))];
}

/** The run that handed this one over, or else the first one it handed over. */
export const relatedRun = (map: MapState, run: MapRun) =>
  map.runs.find((item) => item.id === run.parent) ?? map.runs.find((item) => item.parent === run.id);

export const selectRun = (id: string) =>
  set({ ...state, selectedRunId: id, focused: true, turn: state.turn + 1, moved: false, confirmStop: null });
/** Shows the run too, so the confirm is never armed out of sight. */
export const askStop = (id: string | null) =>
  set({ ...state, selectedRunId: id ?? state.selectedRunId, confirmStop: id });
export const showAll = () => set({ ...state, focused: false, turn: state.turn + 1, moved: false });
export const markMoved = () => {
  if (!state.moved) set({ ...state, moved: true });
};

export function stopBranch(id: string, now = Date.now()) {
  const ids = new Set(branchOf(state, id).filter(isOpen).map((run) => run.id));
  const title = findRun(state, id)?.title;
  set({
    ...state,
    confirmStop: null,
    news: ids.size > 1 ? `Stopped ${title} and ${ids.size - 1} more` : `Stopped ${title}`,
    runs: state.runs.map((run) =>
      ids.has(run.id) ? { ...run, state: 'stopped', endedAt: now, note: 'You stopped it' } : run,
    ),
  });
}

export function sinceLabel(from: number, to: number): string {
  const minutes = Math.max(0, Math.round((to - from) / MIN));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${Math.floor(minutes / 60)} h`;
}
