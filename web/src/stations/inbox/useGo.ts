import { useCallback } from 'react';
import { useEngine } from '../../data/engineStore';
import { useStation } from '../../shell/useStation';
import { describeAction } from '../../actions/namedActions';
import { pullPick } from '../engine/github/pullStatus';
import type { Place } from './asks';

const WAIT_MS = 4000;
const STEP_MS = 50;
const INPUTS = ['pointerdown', 'wheel', 'keydown'] as const;

/** The jump that still waits for its row. One for the app: this screen is gone while the next one loads. */
let stop: (() => void) | null = null;

/** Picks the row once it is there. Whatever the owner does before that ends the wait. */
function pickRow({ row, via, pull }: Place & { row: string }) {
  let timer = 0;
  let waited = 0;
  let turned = false;
  const end = () => {
    window.clearTimeout(timer);
    for (const name of INPUTS) window.removeEventListener(name, onInput, true);
    stop = null;
  };
  // A key that is still held down from the jump itself is no new input.
  const onInput = (event: Event) => {
    if (!(event instanceof KeyboardEvent && event.repeat)) end();
  };
  const look = () => {
    waited += STEP_MS;
    // Until GitHub knows this very pull request, the one it shows can be a namesake.
    const there = !pull || describeAction('github.pick', `pull ${pull}`)?.blocked === null;
    const found = there ? document.querySelector<HTMLElement>(row) : null;
    const turn = !found && !turned && via ? document.querySelector<HTMLElement>(via) : null;
    if (turn) {
      turned = true;
      turn.click();
    }
    if (found) {
      end();
      found.click();
      found.focus();
      found.scrollIntoView?.({ block: 'nearest' });
    } else if (waited > WAIT_MS) end();
    else timer = window.setTimeout(look, STEP_MS);
  };
  for (const name of INPUTS) window.addEventListener(name, onInput, true);
  timer = window.setTimeout(look, STEP_MS);
  stop = end;
}

/**
 * Opens the screen a thing lives on, and picks its row once the screen has read its list.
 * It only selects: every yes is still given with the buttons of that screen.
 */
export function useGo(): (place: Place) => void {
  const { openPlace, openAthena } = useStation();
  const { jumpToPipelineWorkspace } = useEngine();
  return useCallback(
    (place: Place) => {
      stop?.();
      if (place.veta) return openAthena();
      if (place.task) jumpToPipelineWorkspace(place.task.workspaceId, place.task.id);
      if (place.pull) pullPick.key = place.pull;
      openPlace(place.path);
      if (place.row) pickRow({ ...place, row: place.row });
    },
    [jumpToPipelineWorkspace, openAthena, openPlace],
  );
}
