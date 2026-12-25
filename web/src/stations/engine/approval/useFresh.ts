import { useCallback, useSyncExternalStore } from 'react';

/** True while a read is young enough to act on. A time that is missing, broken or still to come is not. */
export function isFresh(asOf: string | null, maxAgeMs: number, now: number): boolean {
  const age = now - Date.parse(asOf ?? '');
  return age >= 0 && age <= maxAgeMs;
}

/** `isFresh`, drawn again at the moment it ends: one timer up to then, and none while the page is hidden. */
export function useFresh(asOf: string | null, maxAgeMs: number): boolean {
  const read = useCallback(() => isFresh(asOf, maxAgeMs, Date.now()), [asOf, maxAgeMs]);
  const watch = useCallback(
    (onChange: () => void) => {
      let timer: number | undefined;
      const arm = () => {
        window.clearTimeout(timer);
        if (document.hidden || !read()) return;
        timer = window.setTimeout(turn, Date.parse(asOf!) + maxAgeMs - Date.now() + 1);
      };
      const turn = () => {
        onChange();
        arm();
      };
      arm();
      document.addEventListener('visibilitychange', turn);
      return () => {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', turn);
      };
    },
    [asOf, maxAgeMs, read],
  );
  return useSyncExternalStore(watch, read);
}
