import { useCallback, useEffect, useRef } from 'react';
import { pressAction } from '../../actions/namedActions';
import { useEngineMap } from '../../data/engineMapStore';
import { useEngine } from '../../data/engineStore';
import { useOptics } from '../../hooks/useOptics';
import { setCalmMotion } from '../../motion';
import { useStation } from '../useStation';
import { readAction } from './actionInfo';
import { clean, type Thing } from './data';
import { getMode, setMode } from './mode';
import type { Effect } from './plan';
import type { Place } from './screens';

/** Longer than the five seconds one read of the Engine may take. */
const ROW_WAIT_MS = 10_000;
const ROW_STEP_MS = 50;
/** Until then only the test id counts: a list that is still loading may hold another row with the same words. */
const WORDS_AFTER_MS = 1000;

const pause = () => new Promise((resolve) => setTimeout(resolve, ROW_STEP_MS));

/** The row of a thing. Its words are the second way, for the day a test id gets another name. */
export function findRow(thing: Thing, byWords: boolean): HTMLElement | null {
  if (!thing.row) return null;
  // A screen on its way out is inert, and still has its rows for a moment.
  const row = [...document.querySelectorAll<HTMLElement>(`[data-testid="${CSS.escape(thing.row)}"]`)].find((item) => !item.closest('[inert]')) ?? null;
  if (row || !byWords || !thing.rowText) return row;
  const fits = [...document.querySelectorAll<HTMLElement>('button')].filter(
    (button) => !button.closest('dialog, nav, [inert]') && clean(button.textContent ?? '').startsWith(thing.rowText!),
  );
  // Two that fit would be a guess.
  return fits.length === 1 ? fits[0]! : null;
}

/** `stay` keeps the dialog open. `dropped` means the owner went on to something else meanwhile. */
export type Outcome = { failed: string } | { stay?: boolean; done?: string; dropped?: true };

export type Perform = (effect: Effect, signal?: AbortSignal) => Promise<Outcome>;

/** `leave` closes the dialog first, so that focus can go to what was opened. */
export function usePerform(leave: (then?: () => void) => void): Perform {
  const { activeDomain, activeEngineTab, selectStation, selectEngineTab, selectSubTab, openEngineWorkspace } = useStation();
  const { jumpToPipelineWorkspace } = useEngine();
  const { selectHarness } = useEngineMap();
  const { setReducedMotion } = useOptics();
  const here = activeDomain === 'engine' ? activeEngineTab : null;
  const tab = useRef(here);
  useEffect(() => {
    tab.current = here;
  }, [here]);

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
    async (thing: Thing, signal?: AbortSignal): Promise<Outcome> => {
      if (thing.kind === 'task' && thing.workspaceId) jumpToPipelineWorkspace(thing.workspaceId, thing.id);
      selectEngineTab(thing.screen);
      if (!thing.row) {
        leave();
        return {};
      }
      // The row appears once its screen has read its list. Nothing may move the focus after the owner went on.
      let arrived = false;
      let row = findRow(thing, false);
      // By the clock: on a busy page each step takes longer than it asks for.
      const start = Date.now();
      while (!row && Date.now() - start < ROW_WAIT_MS) {
        await pause();
        if (tab.current === thing.screen) arrived = true;
        if (signal?.aborted || (arrived && tab.current !== thing.screen)) return { dropped: true };
        row = findRow(thing, Date.now() - start >= WORDS_AFTER_MS);
      }
      if (!row) return { failed: `Approval is open, but it has not shown ${thing.id} after ${ROW_WAIT_MS / 1000} seconds.` };
      const found = row;
      leave(() => {
        found.click();
        found.focus();
        found.scrollIntoView?.({ block: 'nearest' });
      });
      return {};
    },
    [jumpToPipelineWorkspace, leave, selectEngineTab],
  );

  return useCallback(
    async (effect, signal) => {
      switch (effect.do) {
        case 'go':
          leave(() => go(effect.screen.place));
          return {};
        case 'open':
          return open(effect.thing, signal);
        case 'tool':
          leave(() => {
            selectHarness(effect.id);
            selectEngineTab('fleet');
          });
          return {};
        case 'motion':
          setReducedMotion(effect.level === 'still');
          setCalmMotion(effect.level === 'calm');
          leave();
          return { done: `Motion is ${effect.level} now.` };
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
