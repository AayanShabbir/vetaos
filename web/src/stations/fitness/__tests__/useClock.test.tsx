import { act, renderHook } from '@testing-library/react';
import { useClock } from '../useClock';

describe('the clock of the screen', () => {
  let hidden = false;
  const turn = (next: boolean) =>
    act(() => {
      hidden = next;
      document.dispatchEvent(new Event('visibilitychange'));
    });

  beforeEach(() => {
    hidden = false;
    vi.useFakeTimers({ now: Date.parse('2026-12-01T10:00:20Z') });
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('moves at the start of each minute, and only then', () => {
    let renders = 0;
    const { result, unmount } = renderHook(() => {
      renders += 1;
      return new Date(useClock()).toISOString().slice(11, 19);
    });
    act(() => void vi.advanceTimersByTime(39_000));
    expect([result.current, renders]).toEqual(['10:00:20', 1]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current).toBe('10:01:00');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(result.current).toBe('10:02:00');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('has no timer while the tab is hidden, and is right again at once', () => {
    const { result } = renderHook(() => new Date(useClock()).toISOString().slice(11, 19));
    turn(true);
    expect(vi.getTimerCount()).toBe(0);
    act(() => void vi.advanceTimersByTime(600_000));
    expect(result.current).toBe('10:00:20');
    turn(false);
    expect(result.current).toBe('10:10:20');
    expect(vi.getTimerCount()).toBe(1);
  });
});
