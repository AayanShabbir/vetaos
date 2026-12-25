import type { KeyboardEvent } from 'react';

const STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
  PageDown: -7,
  PageUp: 7,
};

/** Keys of a day slider: arrows one day, Page keys one week, Home and End the edges. */
export function moveDay(event: KeyboardEvent, index: number, last: number, pick: (index: number) => void) {
  const step = STEPS[event.key];
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? last : step === undefined ? null : index + step;
  if (next === null) return;
  event.preventDefault();
  event.stopPropagation();
  pick(Math.min(last, Math.max(0, next)));
}
