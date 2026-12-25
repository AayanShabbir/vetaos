import { useSyncExternalStore } from 'react';

/**
 * Notes with a change on its way to the hub. It lives outside the screen: a visit to another station does
 * not stop a write, so it must not make room for the same write again either.
 */
let sending: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function set(next: ReadonlySet<string>) {
  sending = next;
  for (const listener of listeners) listener();
}

/** Runs one write. False when a change to this note still waits for its answer: then nothing is sent. */
export function sendOnce(key: string, write: () => Promise<void>): Promise<void> | false {
  if (sending.has(key)) return false;
  set(new Set(sending).add(key));
  const answer = async () => write();
  return answer().finally(() => set(new Set([...sending].filter((other) => other !== key))));
}

export const useSending = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => sending,
  );
