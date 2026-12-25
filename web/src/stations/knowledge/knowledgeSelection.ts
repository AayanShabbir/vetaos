import { useSyncExternalStore } from 'react';
import { noteIdOf } from './knowledgeAnchor';

/**
 * The open note, the way to it, and the note the map keeps in view. It lives outside the screen, so a
 * visit to another station does not lose the place. Nothing is written to disk.
 */

/** How a step was made. It stands on the trail between two notes. */
export type Via =
  'start' | 'map' | 'link' | 'search' | 'stale' | 'orphan' | 'decision' | 'outline' | 'list';

export interface Step {
  id: string;
  via: Via;
}

export interface Trail {
  steps: readonly Step[];
  /** Whether the reader shows the last step. Null until the owner opened or closed something. */
  open: boolean | null;
}

const LONGEST = 24;
const NOTHING: Trail = { steps: [], open: null };

let trail = NOTHING;
let focusedId: string | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit() {
  for (const listener of listeners) listener();
}

export function setTrail(next: Trail): void {
  trail = { ...next, steps: next.steps.slice(-LONGEST) };
  emit();
}

export function clearTrail(): void {
  if (trail === NOTHING) return;
  trail = NOTHING;
  emit();
}

export const useTrail = () => useSyncExternalStore(subscribe, () => trail);

const lastId = () => trail.steps[trail.steps.length - 1]?.id ?? null;

export function useKnowledgeSelection(): { selectedId: string | null } {
  return { selectedId: useSyncExternalStore(subscribe, lastId) };
}

/** Opens a note from outside the screen, by note id or anchor id. Null closes and forgets it. */
export function selectKnowledge(id: string | null): void {
  if (id === null) {
    // Null closes the reader too, or a vault that opens at its first note would open it again.
    focusedId = null;
    setTrail({ steps: [], open: false });
  } else setTrail({ steps: [...trail.steps, { id: noteIdOf(id), via: 'list' }], open: true });
}

/** Asks the map to keep a note in view. */
export function focusKnowledgeAnchor(id: string | null): void {
  const next = id === null ? null : noteIdOf(id);
  if (next === focusedId) return;
  focusedId = next;
  emit();
}

export function clearKnowledgeAnchor(): void {
  focusKnowledgeAnchor(null);
}

export const useKnowledgeFocus = () => useSyncExternalStore(subscribe, () => focusedId);
