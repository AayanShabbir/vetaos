import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HARNESS_SPECS } from '../../data/harnesses';
import { HarnessOrb, toSpriteState } from '../HarnessOrb';

const STATES = ['working', 'idle', 'attention', 'offline'] as const;

type IoCallback = (entries: { target: Element; isIntersecting: boolean }[]) => void;
let ioCallback: IoCallback | null = null;
const originalIO = globalThis.IntersectionObserver;

beforeAll(() => {
  // Capture the shared observer's callback; jsdom has no IntersectionObserver.
  globalThis.IntersectionObserver = class {
    constructor(cb: IoCallback) {
      ioCallback = cb;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
});

afterAll(() => {
  globalThis.IntersectionObserver = originalIO;
});

describe('HarnessSprite via HarnessOrb', () => {
  it('renders 8 harnesses × 4 statuses with accessible status text', () => {
    expect(HARNESS_SPECS).toHaveLength(8);
    render(
      <div>
        {HARNESS_SPECS.flatMap((h) =>
          STATES.map((s) => <HarnessOrb key={`${s}-${h.id}`} harness={h} status={s} size={32} />),
        )}
      </div>,
    );
    expect(document.querySelectorAll('[data-harness-sprite]')).toHaveLength(32);
    for (const h of HARNESS_SPECS) {
      for (const s of STATES) {
        expect(screen.getByLabelText(`${h.name}, ${s}`)).toHaveAttribute('data-state', s);
      }
    }
  });

  it('maps thinking to working and error to attention at the boundary', () => {
    expect(toSpriteState('thinking')).toBe('working');
    expect(toSpriteState('running')).toBe('working');
    expect(toSpriteState('error')).toBe('attention');
    expect(toSpriteState('offline')).toBe('offline');
    expect(toSpriteState(undefined)).toBe('idle');
  });

  it('hover adds a reaction but never changes the status', async () => {
    const claude = HARNESS_SPECS.find((h) => h.id === 'claude')!;
    render(<HarnessOrb harness={claude} status="attention" size={64} />);
    const orb = screen.getByLabelText('Claude, attention');
    const sprite = orb.querySelector('[data-harness-sprite="claude"]')!;
    await userEvent.hover(sprite);
    expect(orb).toHaveAttribute('data-state', 'attention');
    expect(sprite).toHaveAttribute('data-state', 'attention');
  });

  it('reduced motion freezes every sprite state (static CSS rule present)', () => {
    const css = readFileSync(`${process.cwd()}/src/components/HarnessSprite.module.css`, 'utf8');
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toContain('.reactor');
    expect(block).toContain('.body');
    expect(block).toContain('animation: none');
  });

  it('pauses offscreen sprites and while the document is hidden', () => {
    const codex = HARNESS_SPECS.find((h) => h.id === 'codex')!;
    render(<HarnessOrb harness={codex} status="working" size={32} />);
    const sprite = document.querySelector('[data-harness-sprite="codex"]')!;
    expect(sprite).not.toHaveAttribute('data-paused');
    act(() => ioCallback!([{ target: sprite, isIntersecting: false }]));
    expect(sprite).toHaveAttribute('data-paused', 'true');
    act(() => ioCallback!([{ target: sprite, isIntersecting: true }]));
    expect(sprite).not.toHaveAttribute('data-paused');

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(sprite).toHaveAttribute('data-paused', 'true');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(sprite).not.toHaveAttribute('data-paused');
  });
});
