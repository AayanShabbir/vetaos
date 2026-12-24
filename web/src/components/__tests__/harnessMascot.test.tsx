import { existsSync } from 'node:fs';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HARNESS_SPECS } from '../../data/harnesses';
import { HarnessSprite, type SpriteState } from '../HarnessSprite';

const IDS = HARNESS_SPECS.map((h) => h.id);
const STATES: SpriteState[] = ['working', 'idle', 'attention', 'offline'];

describe('plush mascot images (HarnessSprite)', () => {
  it('shows the asleep image only when offline and the awake image otherwise', () => {
    for (const id of IDS) {
      for (const state of STATES) {
        const { container, unmount } = render(<HarnessSprite harnessId={id} state={state} size={32} />);
        const variant = state === 'offline' ? 'asleep' : 'awake';
        expect(container.querySelector('img')!.getAttribute('src')).toBe(
          `/assets/sprites/mascots/plush/${id}-${variant}.webp`,
        );
        unmount();
      }
    }
  });

  it('every mascot file the renderer points at exists in public/', () => {
    for (const id of IDS) {
      for (const variant of ['awake', 'asleep']) {
        const file = `${process.cwd()}/public/assets/sprites/mascots/plush/${id}-${variant}.webp`;
        expect(existsSync(file), file).toBe(true);
      }
    }
    expect(IDS).toHaveLength(8);
  });

  it('renders a decorative image with a fixed box and async decoding', () => {
    const { container } = render(<HarnessSprite harnessId="grok" state="idle" size={20} />);
    const img = container.querySelector('img')!;
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('width', '20');
    expect(img).toHaveAttribute('height', '20');
    expect(img).toHaveAttribute('decoding', 'async');
  });

  it('renders nothing for an unknown harness id (no fallback mascot)', () => {
    const { container } = render(<HarnessSprite harnessId="cursor" state="idle" size={32} />);
    expect(container).toBeEmptyDOMElement();
  });
});
