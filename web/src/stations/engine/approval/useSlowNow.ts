import { useEffect, useState } from 'react';

/** The time in slow steps. It stands still while nobody can see the page, and catches up after. */
export function useSlowNow(stepMs: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number | undefined;
    const follow = () => {
      window.clearInterval(timer);
      timer = document.hidden ? undefined : window.setInterval(() => setNow(Date.now()), stepMs);
    };
    const turn = () => {
      if (!document.hidden) setNow(Date.now());
      follow();
    };
    follow();
    document.addEventListener('visibilitychange', turn);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', turn);
    };
  }, [stepMs]);
  return now;
}
