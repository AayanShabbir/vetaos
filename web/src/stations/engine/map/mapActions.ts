import { useEffect, useMemo } from 'react';
import { pressAction, registerActions, type NamedAction } from '../../../actions/namedActions';
import { useStation } from '../../../shell/useStation';
import {
  askStop,
  currentRun,
  findRun,
  getMap,
  isOpen,
  MAP_TOOLS,
  selectRun,
  showAll,
  stopBranch,
  type ToolId,
} from './mapStore';

const titleOf = (id: string) => findRun(getMap(), id)?.title ?? 'this run';
const unknownRun = (id: string) => (findRun(getMap(), id) ? null : 'That run is not on the map');
const cannotStop = (id: string) => {
  const run = findRun(getMap(), id);
  if (!run) return unknownRun(id);
  return isOpen(run) ? null : 'It already ended';
};

export const selectToolAction: NamedAction = {
  name: 'map.selectTool',
  label: (id) => `Show ${MAP_TOOLS.find((tool) => tool.id === id)?.name ?? 'this tool'}`,
  blocked: (id) => (MAP_TOOLS.some((tool) => tool.id === id) ? null : 'That tool has not joined yet'),
  run: (id) => {
    const run = currentRun(getMap(), id as ToolId);
    if (run) selectRun(run.id);
  },
};

export const selectRunAction: NamedAction = {
  name: 'map.selectRun',
  label: (id) => `Show ${titleOf(id)}`,
  blocked: unknownRun,
  run: selectRun,
};

export const showAllAction: NamedAction = {
  name: 'map.showAll',
  label: () => 'Show all open work',
  blocked: () => (getMap().focused || getMap().moved ? null : 'Already showing everything'),
  run: showAll,
};

export const askStopAction: NamedAction = {
  name: 'map.askStop',
  label: (id) => `Ask to stop ${titleOf(id)}`,
  blocked: cannotStop,
  run: askStop,
};

export const keepAction: NamedAction = {
  name: 'map.keepRunning',
  label: () => 'Keep it running',
  run: () => askStop(null),
};

export const stopRunAction: NamedAction = {
  name: 'map.stopRun',
  label: (id) => `Stop ${titleOf(id)}`,
  blocked: (id) => cannotStop(id) ?? (getMap().confirmStop === id ? null : 'Needs a confirm first'),
  run: (id) => stopBranch(id),
};

/** Blocked until the Run screen exists: no other screen can show this run. */
export const openRunAction: NamedAction = {
  name: 'map.openRun',
  label: (id) => `Open ${titleOf(id)}`,
  blocked: (id) => unknownRun(id) ?? 'The run screen is not built yet',
  run: () => undefined,
};

/** What ActionButton does, for kit parts that draw their own button (rows, segments). */
export function actionProps(action: NamedAction, arg = '') {
  return {
    'data-action': action.name,
    'data-action-arg': arg || undefined,
    'aria-disabled': action.blocked?.(arg) ? true : undefined,
    onClick: () => pressAction(action.name, arg),
  };
}

/** Actions that need the shell or the screen: the workspace, how glass looks, the sliding details. */
export function useMapActions(setTilt: (tilt: 'flat' | '3d') => void, hideDetails: () => void) {
  const { openEngineWorkspace } = useStation();
  const shell = useMemo(() => {
    const openWorkspace: NamedAction = {
      name: 'engine.openWorkspace',
      label: () => 'Open the workspace',
      run: () => openEngineWorkspace('[data-testid="earth-open-workspace"]'),
    };
    const setGlass: NamedAction = {
      name: 'look.setGlass',
      label: (look) => (look === 'angled' ? 'Angle the glass' : 'Lay the glass flat'),
      run: (look) => setTilt(look === 'angled' ? '3d' : 'flat'),
    };
    const closeDetails: NamedAction = {
      name: 'map.closeDetails',
      label: () => 'Close the run details',
      run: hideDetails,
    };
    return { openWorkspace, setGlass, closeDetails };
  }, [openEngineWorkspace, setTilt, hideDetails]);

  useEffect(
    () =>
      registerActions([
        selectToolAction,
        selectRunAction,
        showAllAction,
        askStopAction,
        keepAction,
        stopRunAction,
        openRunAction,
        ...Object.values(shell),
      ]),
    [shell],
  );
  return shell;
}
