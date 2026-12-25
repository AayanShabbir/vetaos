import { describe, expect, it } from 'vitest';
import { ENGINE_TAB_ORDER } from '../../data/shell';
import { resolveBackdropOwner, SOLAR_FOCUS } from '../backdropArbiter';

describe('backdropArbiter', () => {
  it('gives Life its solar view, whatever the Earth backdrop setting says', () => {
    for (const earthBackdrop of ['on', 'off'] as const) {
      expect(
        resolveBackdropOwner({ domain: 'life', engineTab: 'orbital', documentHidden: false, earthBackdrop }),
      ).toBe('solar');
    }
  });

  it('puts the other stations on the plain window ground', () => {
    for (const domain of ['school', 'fitness', 'money', 'knowledge', 'settings'] as const) {
      for (const earthBackdrop of ['on', 'off'] as const) {
        expect(
          resolveBackdropOwner({ domain, engineTab: 'orbital', documentHidden: false, earthBackdrop }),
        ).toBe('none');
      }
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

  it('draws nothing behind the other Engine tabs, Overview included', () => {
    for (const engineTab of ENGINE_TAB_ORDER.filter((tab) => tab !== 'orbital')) {
      for (const earthBackdrop of ['on', 'off'] as const) {
        expect(
          resolveBackdropOwner({ domain: 'engine', engineTab, documentHidden: false, earthBackdrop }),
        ).toBe('none');
      }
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

  it('has one solar focus, the Sun close-up', () => {
    expect(SOLAR_FOCUS).toBe('sun');
  });
});
