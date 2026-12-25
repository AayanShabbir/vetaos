import { SETTINGS_TAB_LABELS, settingsLabelForId, settingsPageAnchorId } from '../settingsAnchor';

describe('settingsAnchor helpers', () => {
  it('has a label for each of the 8 pages', () => {
    expect(Object.keys(SETTINGS_TAB_LABELS)).toHaveLength(8);
    expect(SETTINGS_TAB_LABELS['settings-page-harnesses']).toBe('Harnesses');
    expect(SETTINGS_TAB_LABELS['settings-page-privacy']).toBe('Privacy & Security');
  });

  it('resolves anchor ids and labels', () => {
    const id = settingsPageAnchorId('appearance');
    expect(id).toBe('settings-page-appearance');
    expect(settingsLabelForId(id)).toBe('Appearance');
    expect(settingsLabelForId('settings-custom-item')).toBe('Custom item');
  });
});
