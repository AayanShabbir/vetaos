import { act, render, renderHook, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOVE, setCalmMotion, useAssemble, useCut, useMotionLevel, useMoves } from '.';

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
  const inCss = [...css.matchAll(/--move-(\w+): (\d+)ms;/g)].map(([, name, ms]) => [name, Number(ms)]);
  expect(Object.fromEntries(inCss)).toEqual(MOVE);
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

describe('a choice that storage does not take', () => {
  const press = (reduced: boolean) =>
    act(() => {
      window.dispatchEvent(new CustomEvent('veta:motion-change', { detail: { reduced } }));
    });
  afterEach(() => {
    vi.restoreAllMocks();
    press(false);
  });

  it('still holds for Reduce motion and for calm, also over an older stored value', () => {
    localStorage.setItem('vetaos.motion.calm', 'false');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useMotionLevel());
    act(() => setCalmMotion(true));
    expect(result.current).toBe('calm');
    press(true);
    expect(result.current).toBe('still');
    press(false);
    expect(result.current).toBe('calm');
  });

  it('is heard while no screen is using motion', () => {
    press(true);
    expect(renderHook(() => useMotionLevel()).result.current).toBe('still');
  });

  it('gives way to a newer choice from another tab', () => {
    const { result } = renderHook(() => useMotionLevel());
    press(true);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'vetaos.v3.reducedMotion', newValue: 'false' }));
    });
    expect(result.current).toBe('full');
  });

  it('does not take the system setting for a choice of the owner', () => {
    const { result } = renderHook(() => useMotionLevel());
    act(() => {
      systemReduced = true;
      systemChanged?.();
    });
    press(true);
    act(() => {
      systemReduced = false;
      systemChanged?.();
    });
    expect(result.current).toBe('full');
  });
});

describe('useMoves', () => {
  it('has other classes when calm, and none when still', () => {
    const full = renderHook(() => useMoves()).result.current;
    act(() => setCalmMotion(true));
    const calm = renderHook(() => useMoves()).result.current;
    expect(calm.settle).toBeTruthy();
    expect(calm.settle).not.toBe(full.settle);
    expect(calm.draw).not.toBe(full.draw);
    systemReduced = true;
    expect(renderHook(() => useMoves()).result.current).toEqual({});
  });

  it('moves nothing in the classes used when calm', () => {
    const css = readFileSync('src/motion/motion.module.css', 'utf8');
    for (const name of ['fade', 'appear']) {
      const rule = css.match(new RegExp(`\\.${name} \\{([^}]*)\\}`))![1]!;
      expect(rule).not.toMatch(/transform|width|clip-path/);
    }
    expect(css.match(/@keyframes appear \{([\s\S]*?)\n\}/)![1]).not.toMatch(/transform|clip-path/);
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

  it("keeps the panel's own class, which a spread would replace", () => {
    const { result } = renderHook(({ ready }) => useAssemble('own class', ready), { initialProps: { ready: true } });
    expect(result.current(0, 'tile').className).toMatch(/^tile ./);
    expect(renderHook(() => useAssemble('own class')).result.current(0, 'tile')).toEqual({ className: 'tile' });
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

  it("keeps the element's own class before, during and after the glitch", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ broken }) => useCut(broken, 'value'), { initialProps: { broken: false } });
    expect(result.current.className).toBe('value');
    rerender({ broken: true });
    expect(result.current.className).toMatch(/^value ./);
    act(() => vi.advanceTimersByTime(MOVE.cut));
    expect(result.current.className).toBe('value');
  });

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
