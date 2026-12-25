import { asLevel, asNumber, asReads, asState } from './query';

describe('address of the Veta lab', () => {
  it('takes only real states', () => {
    expect(asState('thinking')).toBe('thinking');
    for (const text of [null, '', 'toString', 'constructor', '__proto__', 'Idle']) expect(asState(text)).toBe('idle');
  });

  it('never turns bad text into NaN or into zero', () => {
    for (const text of [null, '', '  ', 'loud', 'NaN', 'Infinity']) expect(asLevel(text, 0.6)).toBe(0.6);
    expect(asLevel('0', 0.6)).toBe(0);
    expect(asLevel('7', 0.6)).toBe(1);
    expect(asNumber('-3', 3, 0, 12)).toBe(0);
    expect(asNumber('900', 3, 0, 12)).toBe(12);
  });

  it('keeps only modules that exist', () => {
    expect(asReads('money,nonsense,engine,money', [])).toEqual(['money', 'engine']);
    expect(asReads(null, ['life'])).toEqual(['life']);
    expect(asReads('', ['life'])).toEqual([]);
  });
});
