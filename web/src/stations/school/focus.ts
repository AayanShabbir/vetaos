import { useSyncExternalStore } from 'react';

/**
 * The running focus lock and the minutes already worked. It holds task ids and times only, and lives
 * in this browser tab, so it survives a change of station and a reload.
 */
export interface FocusState {
  lock: { taskId: string; startedAt: number; minutes: number } | null;
  worked: Readonly<Record<string, number>>;
}

const KEY = 'vetaos.school.focus';
const NONE: FocusState = { lock: null, worked: {} };
const listeners = new Set<() => void>();

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

function parse(raw: string | null): FocusState {
  if (!raw) return NONE;
  try {
    const { lock, worked } = JSON.parse(raw) as Partial<FocusState>;
    const known =
      lock && typeof lock.taskId === 'string' && isCount(lock.startedAt) && isCount(lock.minutes);
    return {
      lock: known ? lock : null,
      worked: Object.fromEntries(Object.entries(worked ?? {}).filter(([, value]) => isCount(value))),
    };
  } catch {
    return NONE;
  }
}

function readRaw(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let last: { raw: string | null; state: FocusState } = { raw: null, state: NONE };

function read(): FocusState {
  const raw = readRaw();
  if (raw !== last.raw) last = { raw, state: parse(raw) };
  return last.state;
}

export function writeFocus(state: FocusState): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Without storage there is no lock, and the screen shows none.
  }
  for (const listener of listeners) listener();
}

/** Ends the lock and counts the minutes that really passed, up to the length of the block. */
export function endFocus(now: number): void {
  const { lock, worked } = read();
  if (!lock) return;
  const passed = Math.floor(Math.min(lock.minutes, Math.max(0, (now - lock.startedAt) / 60_000)));
  writeFocus({
    lock: null,
    worked: { ...worked, [lock.taskId]: (worked[lock.taskId] ?? 0) + passed },
  });
}

export function startFocus(taskId: string, minutes: number, now: number): void {
  writeFocus({ ...read(), lock: { taskId, startedAt: now, minutes } });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFocus(): FocusState {
  return useSyncExternalStore(subscribe, read);
}
