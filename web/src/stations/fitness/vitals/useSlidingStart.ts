import { useState } from 'react';

/**
 * Where a view of `length` steps starts. It rests at `home`, the newest part. When the chosen step lies
 * outside, the view moves just far enough to show it, and then holds still, so that it never runs away
 * from under the pointer.
 */
export function useSlidingStart(target: number | null, home: number, length: number) {
  const [start, setStart] = useState(home);
  let next = start;
  if (target === null) next = home;
  else if (target < start) next = target;
  else if (target >= start + length) next = target - length + 1;
  next = Math.min(next, home);
  if (next !== start) setStart(next);
  return [next, setStart] as const;
}
