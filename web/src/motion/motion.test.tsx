import { act, render, renderHook, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOVE, setCalmMotion, useAssemble, useCut, useMotionLevel } from '.';

let systemReduced = false;
let systemChanged: (() => void) | null = null;

beforeEach(() => {
  systemReduced = false;
  localStorage.clear();
  sessionStorage.clear();
  setCalmMotion(false);
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return systemReduced;
    },
    addEventListener: (_: string, listener: () => void) => (systemChanged = listener),
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('keeps the CSS variables and the code on the same numbers', () => {
  const css = readFileSync('src/motion/motion.css', 'utf8');
  for (const [name, ms] of Object.entries(MOVE)) expect(css).toContain(`--move-${name}: ${ms}ms;`);
});

describe('useMotionLevel', () => {
  it('follows the calm setting, the Reduce motion switch and the system, strongest last', () => {
    const { result } = renderHook(() => useMotionLevel());
    expect(result.current).toBe('full');
    act(() => setCalmMotion(true));
    expect(result.current).toBe('calm');
    act(() => {
      localStorage.setItem('vetaos.v3.reducedMotion', 'true');
      window.dispatchEvent(new Event('veta:optics-sync'));
    });
    expect(result.current).toBe('still');
    act(() => {
      localStorage.setItem('vetaos.v3.reducedMotion', 'false');
      window.dispatchEvent(new Event('veta:optics-sync'));
    });
    expect(result.current).toBe('calm');
    act(() => {
      systemReduced = true;
      systemChanged?.();
    });
    expect(result.current).toBe('still');
  });
});

describe('useAssemble', () => {
  const steps = (index: number, value: ReturnType<ReturnType<typeof useAssemble>>) =>
    value.style && (value.style as Record<string, unknown>)['--move-index'] === index;

  it('plays once a session for each screen, also in strict mode', () => {
    const first = renderHook(() => useAssemble('money'), { wrapper: StrictMode });
    expect(steps(3, first.result.current(3))).toBe(true);
    first.unmount();
    expect(renderHook(() => useAssemble('money')).result.current(3)).toEqual({});
    expect(renderHook(() => useAssemble('school')).result.current(0).className).toBeTruthy();
  });

  it('waits until the cold start is over', () => {
    const { result, rerender } = renderHook(({ ready }) => useAssemble('waiting', ready), {
      initialProps: { ready: false },
    });
    expect(result.current(0)).toEqual({});
    rerender({ ready: true });
    expect(result.current(0).className).toBeTruthy();
  });

  it('does not play again for a panel that is added later', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useAssemble('late panel'));
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current(5)).toEqual({});
  });

  it('has no stagger when calm and nothing at all when still', () => {
    setCalmMotion(true);
    const calm = renderHook(() => useAssemble('calm')).result.current(4);
    expect(calm.className).toBeTruthy();
    expect(calm.style).toBeUndefined();
    systemReduced = true;
    expect(renderHook(() => useAssemble('still')).result.current(4)).toEqual({});
  });
});

describe('useCut', () => {
  function Value({ broken }: { broken: boolean }) {
    return <b {...useCut(broken)}>{broken ? 'link lost' : '38%'}</b>;
  }

  it('glitches once when a value breaks, not when it was already broken', () => {
    vi.useFakeTimers();
    const { rerender, unmount } = render(<Value broken={false} />);
    expect(screen.getByText('38%')).not.toHaveAttribute('class');
    rerender(<Value broken />);
    expect(screen.getByText('link lost')).toHaveAttribute('class');
    act(() => vi.advanceTimersByTime(MOVE.cut));
    expect(screen.getByText('link lost')).not.toHaveAttribute('class');
    unmount();
    render(<Value broken />);
    expect(screen.getByText('link lost')).not.toHaveAttribute('class');
  });
});
