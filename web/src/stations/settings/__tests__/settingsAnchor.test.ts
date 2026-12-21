import { readInitialOptics } from '../../../hooks/useOptics';
import {
  MERCURY_FACTS,
  SETTINGS_TAB_LABELS,
  settingsAnchorForId,
  settingsLabelForId,
  settingsPageAnchorId,
  settingsPinDetail,
} from '../settingsAnchor';

describe('settingsAnchor helpers', () => {
  it('exposes Mercury constants and all 8 page labels', () => {
    expect(MERCURY_FACTS.orbitalDistance).toBe('0.387 AU');
    expect(MERCURY_FACTS.orbitalPeriod).toBe('87.969 d');
    expect(Object.keys(SETTINGS_TAB_LABELS)).toHaveLength(8);
    expect(SETTINGS_TAB_LABELS['settings-page-harnesses']).toBe('Harnesses');
    expect(SETTINGS_TAB_LABELS['settings-page-privacy']).toBe('Privacy & Security');
  });

  it('resolves anchor ids, coordinates, labels, and pin details', () => {
    const id = settingsPageAnchorId('appearance');
    expect(id).toBe('settings-page-appearance');
    expect(settingsLabelForId(id)).toBe('Appearance');
    expect(settingsLabelForId('settings-custom-item')).toBe('Custom item');

    const coord = settingsAnchorForId(id);
    expect(coord.lat).toBeGreaterThanOrEqual(-90);
    expect(coord.lat).toBeLessThanOrEqual(90);

    const optics = readInitialOptics();
    expect(settingsPinDetail('harnesses', optics)).toMatchObject({
      badge: 'MERCURY',
      value: '9 LISTED',
      delta: 'APPROVAL UNKNOWN',
      tone: 'neutral',
    });
    expect(settingsPinDetail('appearance', { ...optics, glass: 'crystal', reducedMotion: false })).toMatchObject({
      badge: 'OPTICS',
      value: 'CRYSTAL',
      delta: 'ON',
      tone: 'up',
    });
    expect(settingsPinDetail('appearance', { ...optics, glass: 'frosted', reducedMotion: true })).toMatchObject({
      badge: 'OPTICS',
      value: 'FROSTED',
      delta: 'REDUCED',
      tone: 'neutral',
    });
    expect(settingsPinDetail('about', optics)).toMatchObject({
      badge: 'ABO',
      value: '9 ITEMS',
      tone: 'neutral',
    });
  });
});
