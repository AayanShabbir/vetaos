import { useSyncExternalStore } from 'react';

const FIRST = 'life-tab-today';
let selectedId: string = FIRST;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function watch(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getLifeSelection = (): string => selectedId;

export function setLifeSelection(id: string): void {
  if (selectedId === id) return;
  selectedId = id;
  emit();
}

export function resetLifeSelection(id: string = FIRST): void {
  selectedId = id;
  emit();
}

/** What is chosen in Life: a tab, or one item of it. */
export function useLifeSelection(): { selectedId: string } {
  return { selectedId: useSyncExternalStore(watch, getLifeSelection) };
}

export const selectLife = setLifeSelection;
