import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { coreRead, coreStore } from './client';
import type { CoreReads, Problem, Topic } from './contract';

/** `off` in a browser: only then may a screen show its sample. */
export const useCoreLink = () => useSyncExternalStore(coreStore.watchLink, coreStore.link);

/** The live items of a topic. Its `source` says how good they are. */
export function useCoreTopic<T extends Topic>(topic: T) {
  const watch = useCallback((tell: () => void) => coreStore.watchTopic(topic, tell), [topic]);
  return useSyncExternalStore(watch, () => coreStore.view(topic));
}

export interface CoreReading<T> {
  /** The last good answer. It stays when a later read fails; then `problem` says why. */
  value: T | null;
  problem: Problem | null;
  reading: boolean;
  again: () => void;
}

/** One read, done again when the gateway comes back. `args: null` means: not yet. */
export function useCoreRead<K extends keyof CoreReads>(name: K, args: CoreReads[K][0] | null): CoreReading<CoreReads[K][1]> {
  const up = useCoreLink().state === 'up';
  const key = args && JSON.stringify([name, args]);
  const [turn, setTurn] = useState(0);
  const [got, setGot] = useState<{ key: string; turn: number; value: CoreReads[K][1] | null; problem: Problem | null } | null>(null);
  useEffect(() => {
    if (!up || !key) return;
    let here = true;
    const [readName, readArgs] = JSON.parse(key) as [K, CoreReads[K][0]];
    void coreRead(readName, readArgs).then((answer) => {
      if (!here) return;
      setGot((last) => answer.ok
        ? { key, turn, value: answer.value, problem: null }
        : { key, turn, value: last?.key === key ? last.value : null, problem: answer.problem });
    });
    return () => {
      here = false;
    };
  }, [up, key, turn]);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  const mine = got?.key === key ? got : null;
  const reading = up && key !== null && mine?.turn !== turn;
  return useMemo(() => ({ value: mine?.value ?? null, problem: mine?.problem ?? null, reading, again }), [mine, reading, again]);
}
