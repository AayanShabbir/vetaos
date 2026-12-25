import { useSyncExternalStore } from 'react';

const MINUTE = 60_000;
const readMinute = () => Math.floor(Date.now() / MINUTE) * MINUTE;

/** Calls back when the minute changes. While the tab is hidden nothing runs; it catches up when it is shown. */
function watchMinute(onChange: () => void): () => void {
  let timer: number | undefined;
  const run = () => {
    window.clearTimeout(timer);
    if (document.hidden) return;
    timer = window.setTimeout(() => {
      onChange();
      run();
    }, MINUTE - (Date.now() % MINUTE));
  };
  const onVisibility = () => {
    if (!document.hidden) onChange();
    run();
  };
  run();
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/** Now, to the minute. For words that name a clock time, which do not change every second. */
export function useMinute(): number {
  return useSyncExternalStore(watchMinute, readMinute);
}
