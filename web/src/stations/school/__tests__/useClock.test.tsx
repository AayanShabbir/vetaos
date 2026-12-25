import { act, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { useClock } from '../useClock';

function Clock({ step }: { step: number }) {
  return <output>{new Date(useClock(step)).toISOString().slice(11, 19)}</output>;
}

const hide = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};
const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe('useClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T08:00:20Z'));
  });
  afterEach(() => {
    Reflect.deleteProperty(document, 'hidden');
    vi.useRealTimers();
  });

  it('renders when a step begins and never in between', () => {
    const renders = vi.fn();
    render(
      <Profiler id="clock" onRender={renders}>
        <Clock step={60_000} />
      </Profiler>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('08:00:00');
    pass(39_000);
    expect(renders).toHaveBeenCalledTimes(1);
    pass(1_000);
    expect(screen.getByRole('status')).toHaveTextContent('08:01:00');
    expect(renders).toHaveBeenCalledTimes(2);
  });

  it('has no timer while the tab is hidden, and is right at once when it comes back', () => {
    const { unmount } = render(<Clock step={1000} />);
    expect(vi.getTimerCount()).toBe(1);
    hide(true);
    expect(vi.getTimerCount()).toBe(0);
    pass(600_000);
    expect(screen.getByRole('status')).toHaveTextContent('08:00:20');
    hide(false);
    expect(screen.getByRole('status')).toHaveTextContent('08:10:20');
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
