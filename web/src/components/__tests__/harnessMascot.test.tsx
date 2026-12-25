import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HARNESS_SPECS } from '../../data/harnesses';
import { HarnessSprite, STATE_MARK, type SpriteState } from '../HarnessSprite';

const IDS = HARNESS_SPECS.map((h) => h.id);
const STATES: SpriteState[] = ['working', 'idle', 'attention', 'offline'];

describe('plain harness state marks (HarnessSprite)', () => {
  it('draws the shape of the state for every harness, and no picture', () => {
    expect(IDS).toHaveLength(8);
    for (const id of IDS) {
      for (const state of STATES) {
        const { container, unmount } = render(<HarnessSprite harnessId={id} state={state} size={32} />);
        expect(container.querySelector('path')).toHaveAttribute('d', STATE_MARK[state]);
        expect(container.querySelector('[data-harness-sprite]')).toHaveAttribute('data-state', state);
        expect(container.querySelector('img')).toBeNull();
        unmount();
      }
    }
  });

  it('gives every state its own shape, so colour is never the only sign', () => {
    expect(new Set(STATES.map((state) => STATE_MARK[state])).size).toBe(STATES.length);
  });

  it('is decorative and never larger than 16 px', () => {
    for (const [size, px] of [
      [16, '16'],
      [20, '16'],
      [64, '16'],
    ] as const) {
      const { container, unmount } = render(<HarnessSprite harnessId="grok" state="idle" size={size} />);
      const svg = container.querySelector('svg')!;
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).toHaveAttribute('width', px);
      expect(svg).toHaveAttribute('height', px);
      expect(container.textContent).toBe('');
      unmount();
    }
  });

  it('renders nothing for an unknown harness id (no fallback mark)', () => {
    const { container } = render(<HarnessSprite harnessId="cursor" state="idle" size={32} />);
    expect(container).toBeEmptyDOMElement();
  });
});
