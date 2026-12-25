import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTLE_MS, Tick } from './Tick';

const visible = (root: HTMLElement) => root.querySelector('[aria-hidden="true"]')!;
const spoken = (root: HTMLElement) => root.querySelector('.sr-only')!;

describe('Tick', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete document.documentElement.dataset.motion;
  });

  it('shows the first value at once', () => {
    const { container } = render(<Tick value={1284} />);
    expect(visible(container)).toHaveTextContent('1,284');
  });

  it('settles on the new value in 400 ms and tells a screen reader only the end', () => {
    const { container, rerender } = render(<Tick value={100} />);
    rerender(<Tick value={200} />);
    expect(visible(container)).toHaveTextContent('100');
    expect(spoken(container)).toHaveTextContent('200');
    act(() => void vi.advanceTimersByTime(SETTLE_MS / 2));
    const half = Number(visible(container).textContent);
    expect(half).toBeGreaterThan(100);
    expect(half).toBeLessThan(200);
    act(() => void vi.advanceTimersByTime(SETTLE_MS / 2 + 34));
    expect(visible(container)).toHaveTextContent('200');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts from the number on the screen when a value comes in halfway', () => {
    const { container, rerender } = render(<Tick value={0} />);
    rerender(<Tick value={1000} />);
    act(() => void vi.advanceTimersByTime(200));
    const half = visible(container).textContent;
    rerender(<Tick value={0} />);
    expect(visible(container).textContent).toBe(half);
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 34));
    expect(visible(container)).toHaveTextContent('0');
  });

  it('never turns null into a number', () => {
    const { container, rerender } = render(<Tick value={null} unit="ms" />);
    expect(visible(container).textContent).toBe('not known');
    rerender(<Tick value={5} unit="ms" />);
    expect(visible(container)).toHaveTextContent('5 ms');
    rerender(<Tick value={null} unit="ms" />);
    expect(visible(container).textContent).toBe('not known');
    rerender(<Tick value={NaN} />);
    expect(visible(container).textContent).toBe('not known');
  });

  it('jumps to the end when motion is reduced', () => {
    document.documentElement.dataset.motion = 'reduced';
    const { container, rerender } = render(<Tick value={100} />);
    rerender(<Tick value={200} />);
    expect(visible(container)).toHaveTextContent('200');
    expect(vi.getTimerCount()).toBe(0);
  });
});
