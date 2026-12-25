import { describe, expect, it } from 'vitest';
import { resolveBackdropOwner, SOLAR_FOCUS } from '../backdropArbiter';

describe('backdropArbiter', () => {
  it('gives Life its solar view', () => {
    expect(resolveBackdropOwner({ domain: 'life', documentHidden: false })).toBe('solar');
  });

  it('puts the Engine and the other stations on the plain window ground', () => {
    for (const domain of ['engine', 'school', 'fitness', 'money', 'knowledge', 'settings'] as const) {
      expect(resolveBackdropOwner({ domain, documentHidden: false })).toBe('none');
    }
  });

  it('returns none when document is hidden regardless of route', () => {
    for (const domain of ['life', 'engine'] as const) {
      expect(resolveBackdropOwner({ domain, documentHidden: true })).toBe('none');
    }
  });

  it('has one solar focus, the Sun close-up', () => {
    expect(SOLAR_FOCUS).toBe('sun');
  });
});
