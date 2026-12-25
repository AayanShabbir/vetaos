import { useCallback } from 'react';
import { pressAction } from '../../actions/namedActions';
import { useEngineMap } from '../../data/engineMapStore';
import { useEngine } from '../../data/engineStore';
import { useOptics } from '../../hooks/useOptics';
import { useStation } from '../useStation';
import { readAction } from './actionInfo';
import type { Thing } from './data';
import { getMode, setMode } from './mode';
import type { Effect } from './plan';
import type { Place } from './screens';

const ROW_WAIT_MS = 4000;
const ROW_STEP_MS = 50;

/** The row appears once its screen has read its list. Null when it never does. */
async function waitForRow(testId: string): Promise<HTMLElement | null> {
  for (let waited = 0; waited <= ROW_WAIT_MS; waited += ROW_STEP_MS) {
    const row = document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`);
    if (row) return row;
    await new Promise((resolve) => setTimeout(resolve, ROW_STEP_MS));
  }
  return null;
}

/** Null when it worked, else why not. `stay` keeps the dialog open. */
export type Outcome = { failed: string } | { stay?: boolean; done?: string };

/** `leave` closes the dialog first, so that focus can go to what was opened. */
export function usePerform(leave: (then?: () => void) => void): (effect: Effect) => Promise<Outcome> {
  const { selectStation, selectEngineTab, selectSubTab, openEngineWorkspace } = useStation();
  const { jumpToPipelineWorkspace } = useEngine();
  const { selectHarness } = useEngineMap();
  const { setReducedMotion } = useOptics();

  const go = useCallback(
    (place: Place) => {
      if (place.kind === 'tab') selectEngineTab(place.tab);
      else if (place.kind === 'workspace') openEngineWorkspace();
      else if (place.kind === 'station') selectStation(place.station);
      else {
        selectSubTab(place.station, place.section);
        selectStation(place.station);
      }
    },
    [openEngineWorkspace, selectEngineTab, selectStation, selectSubTab],
  );

  const open = useCallback(
    async (thing: Thing): Promise<Outcome> => {
      if (thing.kind === 'task' && thing.workspaceId) jumpToPipelineWorkspace(thing.workspaceId, thing.id);
      selectEngineTab(thing.screen);
      if (!thing.row) {
        leave();
        return {};
      }
      const row = await waitForRow(thing.row);
      if (!row) return { failed: `Approval is open, but ${thing.id} is not in its list.` };
      leave(() => {
        row.click();
        row.focus();
        row.scrollIntoView?.({ block: 'nearest' });
      });
      return {};
    },
    [jumpToPipelineWorkspace, leave, selectEngineTab],
  );

  return useCallback(
    async (effect) => {
      switch (effect.do) {
        case 'go':
          leave(() => go(effect.screen.place));
          return {};
        case 'open':
          return open(effect.thing);
        case 'tool':
          leave(() => {
            selectHarness(effect.id);
            selectEngineTab('fleet');
          });
          return {};
        case 'motion':
          setReducedMotion(effect.level === 'still');
          leave();
          return { done: effect.level === 'still' ? 'Motion is still now.' : 'Motion is full now.' };
        case 'keys':
          setMode('keys');
          return { stay: true };
        case 'list':
          return { stay: true };
        case 'press': {
          // The plan is as old as the last key press, so the button is looked at once more.
          const { blocked } = readAction(effect.name, effect.arg);
          if (blocked) return { failed: blocked };
          const before = getMode();
          const result = pressAction(effect.name, effect.arg);
          if (!result.ok) return { failed: result.reason };
          // These change what this dialog shows, so it stays.
          if (effect.name === 'shell.search') setMode('search');
          if (effect.name === 'shell.search' || getMode() !== before) return { stay: true };
          leave();
          return {};
        }
      }
    },
    [go, leave, open, selectEngineTab, selectHarness, setReducedMotion],
  );
}
