import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './hooks';

const NINE = Date.parse('2026-12-24T09:00:00Z');
const NOON = Date.parse('2026-12-24T12:00:00Z');

describe('useNow', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is right in the very first render after the clock stood still', () => {
    const seen: number[] = [];
    function Clock() {
      seen.push(useNow());
      return null;
    }
    vi.setSystemTime(NINE);
    render(<Clock />).unmount();
    seen.length = 0;
    vi.setSystemTime(NOON);
    const { unmount } = render(<Clock />);
    expect(seen).toEqual([NOON]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(seen).toEqual([NOON, NOON + 1000]);
    unmount();
  });

  it('rests in a hidden tab and is right at once when the tab comes back', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const seen: number[] = [];
    function Clock() {
      seen.push(useNow());
      return null;
    }
    vi.setSystemTime(NINE);
    const { unmount } = render(<Clock />);
    expect(vi.getTimerCount()).toBe(1);

    hidden.mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(vi.getTimerCount()).toBe(0);

    hidden.mockReturnValue(false);
    vi.setSystemTime(NOON);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(seen.at(-1)).toBe(NOON);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    hidden.mockRestore();
  });

  it('starts no timer where nothing counts on', () => {
    function Clock() {
      return <>{useNow(false)}</>;
    }
    const { unmount } = render(<Clock />);
    expect(vi.getTimerCount()).toBe(0);
    unmount();
  });
});
