import { useSyncExternalStore } from 'react';

/**
 * What the palette dialog shows. The station store only knows open or closed, so the kind lives here:
 * the search list, the command line, or the keys of this screen.
 */
export type CommandMode = 'search' | 'command' | 'keys';

interface ModeState {
  mode: CommandMode;
  /** Text the line starts with. */
  line: string;
}

const START: ModeState = { mode: 'search', line: '' };
let state = START;
const listeners = new Set<() => void>();
let innerEscape: (() => boolean) | null = null;

export const getMode = (): CommandMode => state.mode;

export function setMode(mode: CommandMode, line = ''): void {
  state = { mode, line };
  for (const listener of listeners) listener();
}

export const resetMode = (): void => {
  if (state !== START) {
    state = START;
    for (const listener of listeners) listener();
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useMode = (): ModeState => useSyncExternalStore(subscribe, () => state);

/** Something inside the dialog that Escape puts away first: a question that waits for a second Enter. */
export function onInnerEscape(handler: () => boolean): () => void {
  innerEscape = handler;
  return () => {
    if (innerEscape === handler) innerEscape = null;
  };
}

/** True when something inside the dialog took the Escape, so the dialog itself stays. */
export const escapeInside = (): boolean => innerEscape?.() ?? false;
