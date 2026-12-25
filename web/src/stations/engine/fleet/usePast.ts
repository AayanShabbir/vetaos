import { useEffect, useState } from 'react';

/**
 * True when a reading is older than `maxAgeMs`. It renders once, at the moment the reading gets old:
 * one timer for each reading, none while the tab is hidden, and a fresh look when the tab comes back.
 */
export function usePast(asOf: string | null, maxAgeMs: number): boolean {
  const [oldReading, setOldReading] = useState<string | null>(null);
  useEffect(() => {
    const read = asOf === null ? Number.NaN : Date.parse(asOf);
    if (Number.isNaN(read)) return;
    let timer: number | undefined;
    const look = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const left = read + maxAgeMs - Date.now();
      if (left < 0) setOldReading(asOf);
      else timer = window.setTimeout(look, left + 1);
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [asOf, maxAgeMs]);
  return asOf !== null && oldReading === asOf;
}
