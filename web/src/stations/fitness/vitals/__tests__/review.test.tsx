import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VitalsPanel } from '../VitalsPanel';
import { sampleBroken, sampleVitals } from '../sample';

const region = (name: string) => screen.getByRole('region', { name });
const heart = () => screen.getByRole('slider', { name: 'Resting heart rate, day' });
const nights = () => screen.getByRole('slider', { name: 'Sleep, night' });
const square = () => within(region('Workouts')).getByRole('button', { pressed: true });
const says = (slider: HTMLElement) => slider.getAttribute('aria-valuetext');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('focus in the workout squares', () => {
  it('does not come back after a key that could not move', async () => {
    const user = userEvent.setup();
    render(<VitalsPanel data={sampleVitals()} />);
    square().focus();
    await user.keyboard('{End}{ArrowRight}');
    expect(square()).toHaveFocus();
    nights().focus();
    await user.keyboard('{ArrowLeft}');
    expect(nights()).toHaveFocus();
    expect(says(nights())).toMatch(/^Wed 23 Dec 2026/);
  });

  it('does not come back when the clock ticks', () => {
    vi.useFakeTimers();
    render(<VitalsPanel data={sampleVitals()} />);
    square().focus();
    fireEvent.keyDown(square(), { key: 'End' });
    fireEvent.keyDown(square(), { key: 'ArrowRight' });
    heart().focus();
    act(() => vi.advanceTimersByTime(61_000));
    expect(heart()).toHaveFocus();
  });
});

describe('days before the last 90', () => {
  it('counts the slider over the whole file and steps one day from an old day', async () => {
    const user = userEvent.setup();
    render(<VitalsPanel data={sampleVitals()} />);
    square().focus();
    await user.keyboard('{Home}');
    for (const slider of [heart(), nights()]) {
      expect(slider).toHaveAttribute('aria-valuemax', '365');
      expect(slider).toHaveAttribute('aria-valuenow', '1');
      expect(says(slider)).toMatch(/^Thu 25 Dec 2025: /);
    }
    heart().focus();
    await user.keyboard('{ArrowRight}');
    expect(says(heart())).toMatch(/^Fri 26 Dec 2025: /);
    expect(heart()).toHaveAttribute('aria-valuenow', '2');
  });

  it('are reached from the slider itself, one day at a time and all the way', () => {
    render(<VitalsPanel data={sampleVitals()} />);
    // The left edge of the first view.
    heart().getBoundingClientRect = () => ({ left: 0, width: 900 }) as DOMRect;
    fireEvent.pointerDown(heart(), { clientX: 1 });
    expect(says(heart())).toMatch(/^Sat 26 Sep 2026: /);
    fireEvent.keyDown(heart(), { key: 'ArrowLeft' });
    expect(says(heart())).toMatch(/^Fri 25 Sep 2026: /);
    fireEvent.keyDown(heart(), { key: 'Home' });
    expect(heart()).toHaveAttribute('aria-valuenow', '1');
    fireEvent.keyDown(heart(), { key: 'End' });
    expect(heart()).toHaveAttribute('aria-valuenow', '365');
  });

  it('are reached by whole pages, and by a year at once', async () => {
    const user = userEvent.setup();
    render(<VitalsPanel data={sampleVitals()} />);
    const key = (name: string) => screen.getByRole('button', { name });
    expect(key('Later days')).toHaveAttribute('aria-disabled', 'true');
    await user.click(key('Earlier days'));
    expect(says(heart())).toMatch(/^Fri 25 Sep 2026: .* now$/);
    expect(says(nights())).toMatch(/^Fri 25 Sep 2026: /);
    for (let i = 0; i < 5; i += 1) await user.click(key('Earlier days'));
    expect(key('Earlier days')).toHaveAttribute('aria-disabled', 'true');
    // The view stops with the first day of the file at its left edge.
    heart().getBoundingClientRect = () => ({ left: 0, width: 900 }) as DOMRect;
    fireEvent.pointerMove(heart(), { clientX: 1 });
    expect(says(heart())).toMatch(/^Thu 25 Dec 2025: /);
    await user.click(key('1 year'));
    fireEvent.pointerMove(heart(), { clientX: 899 });
    expect(says(heart())).toMatch(/^Thu 24 Dec 2026: /);
  });
});

describe('a file dropped on a screen that already has data', () => {
  const zip = new File(['x'], 'export.zip', { type: 'application/zip' });
  const dropOn = (target: Element, files = [zip]) => {
    const event = createEvent.drop(target, { dataTransfer: { files, types: ['Files'] } });
    fireEvent(target, event);
    return event;
  };

  it('is passed on, and the browser does not open it', () => {
    const onImport = vi.fn();
    render(<VitalsPanel data={sampleVitals()} onImport={onImport} />);
    expect(dropOn(region('Signals')).defaultPrevented).toBe(true);
    expect(onImport).toHaveBeenCalledExactlyOnceWith(zip);
    expect(screen.getByRole('status')).toHaveTextContent('Passed on: export.zip');
    expect(dropOn(document.body).defaultPrevented).toBe(true);
    expect(onImport).toHaveBeenCalledTimes(1);
    dropOn(region('Signals'), [zip, zip]);
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Give one file');
  });

  it('is not talked about any more once the new data is there', () => {
    const { rerender } = render(<VitalsPanel data={sampleVitals()} onImport={() => {}} />);
    dropOn(region('Signals'));
    rerender(<VitalsPanel data={sampleVitals()} onImport={() => {}} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(region('Diagnostics')).toHaveTextContent('Last reading 24 Dec 2026');
  });
});

describe('nights that are not in the file or cannot be read', () => {
  const MISSING = ['hrv_sdnn', 'resting_hr', 'sleep_hours', 'respiratory_rate'];
  const broken: Record<string, (s: object) => object[]> = {
    unit: (s: object) => [{ ...s, unit: 's' }],
    days: (s: object) => [{ ...s, baseline: null, state: 'unknown', series: [{ day: 'x', value: 7 }] }],
    gone: () => [],
  };

  it.each([
    ['unit', [], 'The file gives no score'],
    ['gone', [], 'The file gives no score'],
    ['unit', MISSING, 'Sleepcould not be read'],
    ['days', MISSING, 'Sleepsome days could not be read'],
    ['gone', MISSING, 'Sleepno readings'],
  ] as const)('are not counted as 0 (%s, missing: %j)', (how, missing, says) => {
    const data = sampleVitals();
    const signals = data.signals.flatMap((s) => (s.id === 'sleep_hours' ? broken[how]!(s) : [s]));
    render(<VitalsPanel data={{ ...data, signals, readiness: { score: null, parts: [], missing } }} />);
    expect(region('Readiness')).not.toHaveTextContent('0 of 14');
    expect(region('Readiness')).toHaveTextContent('Unknown.');
    expect(region('Readiness')).toHaveTextContent(says);
  });
});

describe('nights that cannot be read beside a part that can be judged', () => {
  it('are not what the score is said to wait for', () => {
    const data = sampleVitals();
    const signals = data.signals.map((s) =>
      s.id === 'sleep_hours' ? { ...s, baseline: null, state: 'unknown', series: [{ day: 'x', value: 7 }] } : s,
    );
    const readiness = { score: null, parts: data.readiness.parts.slice(0, 1), missing: ['sleep_hours'] };
    render(<VitalsPanel data={{ ...data, signals, readiness }} />);
    expect(region('Readiness')).toHaveTextContent('Unknown. The score needs 2 parts, and 1 can be judged now.');
    expect(region('Readiness')).not.toHaveTextContent('Not enough nights yet');
  });
});

describe('the width of the workout calendar', () => {
  it('is measured when the workouts arrive later, and let go when they leave', () => {
    const live = new Set<Element>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        seen: Element[] = [];
        constructor(readonly tell: (entries: unknown[]) => void) {}
        observe(element: Element) {
          this.seen.push(element);
          live.add(element);
          this.tell([{ contentRect: { width: 40 + 20 * 30 } }]);
        }
        disconnect() {
          this.seen.forEach((element) => live.delete(element));
        }
      },
    );
    const { rerender } = render(<VitalsPanel data={sampleBroken()} />);
    rerender(<VitalsPanel data={sampleVitals()} />);
    // 30 weeks fit. The last one stops on Thursday.
    expect(within(region('Workouts')).getAllByRole('button')).toHaveLength(30 * 7 - 3);
    rerender(<VitalsPanel data={sampleBroken()} />);
    expect(live.size).toBe(0);
  });
});
