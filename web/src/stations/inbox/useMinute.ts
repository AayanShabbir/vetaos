import { useSyncExternalStore } from 'react';

const MINUTE = 60_000;
const read = () => Math.floor(Date.now() / MINUTE) * MINUTE;

/** Wakes at each full minute while the window is shown. Hidden, nothing runs; on return it catches up. */
function watch(onChange: () => void): () => void {
  let timer: number | undefined;
  const stop = () => {
    window.clearTimeout(timer);
    timer = undefined;
  };
  const plan = () => {
    stop();
    if (document.hidden) return;
    timer = window.setTimeout(
      () => {
        onChange();
        plan();
      },
      MINUTE - (Date.now() % MINUTE),
    );
  };
  const onShow = () => {
    if (!document.hidden) onChange();
    plan();
  };
  plan();
  document.addEventListener('visibilitychange', onShow);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', onShow);
  };
}

/** Now, in whole minutes. Ages are said in minutes, so a clock of seconds would only cost work. */
export const useMinute = () => useSyncExternalStore(watch, read);
