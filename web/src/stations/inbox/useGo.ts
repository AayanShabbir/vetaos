import { useCallback, useRef } from 'react';
import { useEngine } from '../../data/engineStore';
import { useStation } from '../../shell/useStation';
import type { Place } from './asks';

const WAIT_MS = 4000;
const STEP_MS = 50;

/**
 * Opens the screen a thing lives on, and picks its row once the screen has read its list.
 * It only selects: every yes is still given with the buttons of that screen.
 */
export function useGo(): (place: Place) => void {
  const { openPlace, openAthena, selectSubTab } = useStation();
  const { jumpToPipelineWorkspace } = useEngine();
  // This screen is gone while the next one loads, so only a newer jump ends the wait.
  const turn = useRef(0);
  return useCallback(
    (place: Place) => {
      const mine = ++turn.current;
      if (place.veta) return openAthena();
      if (place.task) jumpToPipelineWorkspace(place.task.workspaceId, place.task.id);
      if (place.lifeTab) selectSubTab('life', place.lifeTab);
      openPlace(place.path);
      const { row } = place;
      if (!row) return;
      const look = (waited: number) => {
        if (mine !== turn.current) return;
        const found = document.querySelector<HTMLElement>(row);
        if (found) {
          found.click();
          found.focus();
          found.scrollIntoView?.({ block: 'nearest' });
        } else if (waited < WAIT_MS) window.setTimeout(() => look(waited + STEP_MS), STEP_MS);
      };
      window.setTimeout(() => look(0), STEP_MS);
    },
    [jumpToPipelineWorkspace, openAthena, openPlace, selectSubTab],
  );
}
