import { describe, expect, it } from 'vitest';
import { resolveBackdropOwner, resolveSolarFocus } from '../backdropArbiter';

describe('backdropArbiter', () => {
  it('routes the six non-Engine stations to solar when visible', () => {
    for (const domain of ['life', 'school', 'fitness', 'money', 'knowledge', 'settings'] as const) {
      expect(
        resolveBackdropOwner({
          domain,
          engineTab: 'orbital',
          documentHidden: false,
          earthBackdrop: 'on',
        }),
      ).toBe('solar');
      expect(
        resolveBackdropOwner({
          domain,
          engineTab: 'orbital',
          documentHidden: false,
          earthBackdrop: 'off',
        }),
      ).toBe('solar');
    }
  });

  it('keeps Engine Map on earth even when earthBackdrop is off', () => {
    expect(
      resolveBackdropOwner({
        domain: 'engine',
        engineTab: 'orbital',
        documentHidden: false,
        earthBackdrop: 'off',
      }),
    ).toBe('earth');
  });

  it('routes Engine Overview to solar (4K Sun) even when earthBackdrop is off', () => {
    for (const earthBackdrop of ['on', 'off'] as const) {
      expect(
        resolveBackdropOwner({
          domain: 'engine',
          engineTab: 'overview',
          documentHidden: false,
          earthBackdrop,
        }),
      ).toBe('solar');
    }
  });

  it('respects earthBackdrop on non-Map, non-Overview Engine tabs', () => {
    for (const engineTab of ['pipelines', 'fleet', 'system'] as const) {
      expect(
        resolveBackdropOwner({
          domain: 'engine',
          engineTab,
          documentHidden: false,
          earthBackdrop: 'on',
        }),
      ).toBe('earth');
      expect(
        resolveBackdropOwner({
          domain: 'engine',
          engineTab,
          documentHidden: false,
          earthBackdrop: 'off',
        }),
      ).toBe('none');
    }
  });

  it('returns none when document is hidden regardless of route', () => {
    expect(
      resolveBackdropOwner({
        domain: 'life',
        engineTab: 'orbital',
        documentHidden: true,
        earthBackdrop: 'on',
      }),
    ).toBe('none');
    expect(
      resolveBackdropOwner({
        domain: 'engine',
        engineTab: 'orbital',
        documentHidden: true,
        earthBackdrop: 'on',
      }),
    ).toBe('none');
  });

  it('gives Life the Sun close-up and every other station the overview', () => {
    expect(resolveSolarFocus('life')).toBe('sun');
    const otherStations = ['school', 'money', 'fitness', 'knowledge', 'settings'] as const;
    expect(new Set(otherStations.map((d) => resolveSolarFocus(d)))).toEqual(new Set(['overview']));
    expect(resolveSolarFocus('engine')).toBe('sun');
  });
});
