import { useEffect, useState } from 'react';
import { MINUTE } from './overviewRuns';

/**
 * The time, moved on at each full minute: nothing here shows seconds, so nothing is drawn each second.
 * While the tab is hidden there is no timer; it catches up when the tab is seen again.
 */
export function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      timer = document.hidden ? undefined : window.setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    };
    const tick = () => {
      setNow(Date.now());
      arm();
    };
    const onSeen = () => (document.hidden ? arm() : tick());
    arm();
    document.addEventListener('visibilitychange', onSeen);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onSeen);
    };
  }, [on]);
  return now;
}
