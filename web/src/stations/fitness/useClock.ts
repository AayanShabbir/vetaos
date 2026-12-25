import { useEffect, useState } from 'react';

const MINUTE = 60_000;

/** The time, read again at the start of each minute. While the tab is hidden no timer runs. */
export function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    };
    const tick = () => {
      setNow(Date.now());
      wait();
    };
    const onVisible = () => {
      clearTimeout(timer);
      if (!document.hidden) tick();
    };
    if (!document.hidden) wait();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}
