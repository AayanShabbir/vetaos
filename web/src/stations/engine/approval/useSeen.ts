import { useState } from 'react';

/**
 * Remembers what was on screen when a decision was opened: an approval is sent for that, never for what
 * took its place. `key` holds everything the owner judges by. When it moves, or can no longer be read,
 * `changed` says so until the owner takes the new one.
 */
export function useSeen<T>(now: T | null, key: string | null) {
  const [kept, setKept] = useState({ value: now, key });
  // It may arrive after the first draw. That first one is the one that was opened.
  if (kept.key === null && key !== null) setKept({ value: now, key });
  const seen = kept.key === null ? { value: now, key } : kept;
  return {
    seen: seen.value,
    changed: seen.key !== null && seen.key !== key,
    take: () => setKept({ value: now, key }),
  };
}
