import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useMinute } from '../useMinute';

const START = Date.parse('2026-12-25T12:00:30Z');
const MINUTE = 60_000;
let hidden = false;
const show = (on: boolean) => {
  hidden = !on;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('draws once a minute, on the minute', () => {
  const draw = vi.fn(useMinute);
  const { result } = renderHook(draw);
  const before = draw.mock.calls.length;
  act(() => void vi.advanceTimersByTime(29_000));
  expect(draw).toHaveBeenCalledTimes(before);
  act(() => void vi.advanceTimersByTime(1000));
  expect(draw).toHaveBeenCalledTimes(before + 1);
  expect(result.current).toBe(START + MINUTE / 2);
});

it('has no timer while the tab is hidden or after it is gone, and catches up on return', () => {
  const { result, unmount } = renderHook(useMinute);
  show(false);
  expect(vi.getTimerCount()).toBe(0);
  act(() => void vi.advanceTimersByTime(10 * MINUTE));
  expect(result.current).toBe(START - MINUTE / 2);
  show(true);
  expect(result.current).toBe(START - MINUTE / 2 + 10 * MINUTE);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
