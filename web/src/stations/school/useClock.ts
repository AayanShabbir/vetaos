import { useCallback, useSyncExternalStore } from 'react';

/**
 * The time in whole steps of `step` ms. It wakes up only when the next step begins, and not at all
 * while the tab is hidden, so a screen that counts minutes does nothing in between.
 */
export function useClock(step: number): number {
  const subscribe = useCallback(
    (onChange: () => void) => {
      let timer: number | undefined;
      const arm = () => {
        window.clearTimeout(timer);
        if (document.hidden) return;
        timer = window.setTimeout(wake, step - (Date.now() % step));
      };
      const wake = () => {
        onChange();
        arm();
      };
      arm();
      document.addEventListener('visibilitychange', wake);
      return () => {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', wake);
      };
    },
    [step],
  );
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / step) * step);
}
