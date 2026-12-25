import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Truth } from './Truth';

const NOW = Date.parse('2026-12-24T12:00:00Z');

describe('Truth', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('counts the age of live data on by itself', () => {
    const { container } = render(
      <Truth source={{ state: 'live', asOf: '2026-12-24T11:59:56Z' }} />,
    );
    expect(container).toHaveTextContent('LIVE4s');
    act(() => void vi.advanceTimersByTime(3000));
    expect(container).toHaveTextContent('LIVE7s');
  });

  it('stops the clock when the last badge goes away', () => {
    const { unmount } = render(<Truth source={{ state: 'live', asOf: null }} />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says that an age is not known instead of showing 0', () => {
    const { container, rerender } = render(<Truth source={{ state: 'live', asOf: null }} />);
    expect(container).toHaveTextContent('LIVEage not known');
    rerender(<Truth source={{ state: 'stale', asOf: 'yesterday-ish' }} />);
    expect(container).toHaveTextContent('STALEage not known');
    rerender(<Truth source={{ state: 'live', asOf: '2026-12-24T14:00:00Z' }} />);
    expect(container).toHaveTextContent('LIVEage not known');
  });

  it('gives the reason, and says so when there is none', () => {
    const { rerender } = render(
      <Truth source={{ state: 'unknown', asOf: null, reason: 'never connected' }} />,
    );
    expect(screen.getByText('UNKNOWN')).toBeInTheDocument();
    expect(screen.getByText('never connected')).toBeInTheDocument();
    rerender(<Truth source={{ state: 'unknown', asOf: null }} />);
    expect(screen.getByText('reason not given')).toBeInTheDocument();
  });

  it('gives sample data no age', () => {
    const { container } = render(
      <Truth source={{ state: 'sample', asOf: '2026-12-24T11:59:56Z' }} />,
    );
    expect(container.textContent).toBe('SAMPLE');
    expect(vi.getTimerCount()).toBe(0);
  });
});
