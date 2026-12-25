import { useCallback, useSyncExternalStore } from 'react';
import type { Source } from '../../../components/deck';

/** A reading that nobody has repeated for this long is not called live any more. */
export const FRESH_MS = 5 * 60_000;

/** True when it is too old to be live, or does not say when it was read. */
export const isOld = (asOf: string | null, now: number) => !(now - Date.parse(asOf ?? '') < FRESH_MS);

/** What says LIVE but was not read again in time is STALE, with its age. */
export function aged(source: Source, old: boolean): Source {
  if (source.state !== 'live' || !old) return source;
  const why = source.asOf === null ? 'it does not say when it was read' : 'GitHub was not read again since';
  return { ...source, state: 'stale', reason: source.reason ? `${source.reason}; ${why}` : why };
}

/**
 * One digit for each time, 1 when it is too old. It changes, and draws again, only when one of them gets
 * too old: one timer up to that moment, and none while the tab is hidden.
 */
export function useOld(times: readonly (string | null)[]): string {
  const key = times.map((time) => time ?? '').join('|');
  const read = useCallback(() => key.split('|').map((time) => (isOld(time, Date.now()) ? '1' : '0')).join(''), [key]);
  const watch = useCallback(
    (onChange: () => void) => {
      let timer: number | undefined;
      const arm = () => {
        window.clearTimeout(timer);
        if (document.hidden) return;
        const now = Date.now();
        const ends = key.split('|').map((time) => Date.parse(time) + FRESH_MS).filter((end) => end > now);
        if (ends.length) {
          timer = window.setTimeout(() => {
            onChange();
            arm();
          }, Math.min(...ends) - now);
        }
      };
      const onShow = () => {
        onChange();
        arm();
      };
      arm();
      document.addEventListener('visibilitychange', onShow);
      return () => {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', onShow);
      };
    },
    [key],
  );
  return useSyncExternalStore(watch, read);
}
