import { useSyncExternalStore } from 'react';
import { settingsPageAnchorId } from './settingsAnchor';

/** Which page of Settings was chosen last, and which one the screen shows now (null when Settings is closed). */
let selectedId = settingsPageAnchorId('harnesses');
let shownId: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSettingsSelection(): { selectedId: string; shownId: string | null } {
  const selected = useSyncExternalStore(subscribe, () => selectedId);
  const shown = useSyncExternalStore(subscribe, () => shownId);
  return { selectedId: selected, shownId: shown };
}

export function selectSettings(id: string): void {
  if (selectedId === id) return;
  selectedId = id;
  emit();
}

export function focusSettingsAnchor(id: string | null): void {
  if (shownId === id) return;
  shownId = id;
  emit();
}

export function clearSettingsAnchor(): void {
  focusSettingsAnchor(null);
}
