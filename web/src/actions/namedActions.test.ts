import { describe, expect, it, vi } from 'vitest';
import { describeAction, listActions, pressAction, registerActions } from './namedActions';

describe('two parts of a screen with the same action name', () => {
  it('gives the name to the last one, and back to the first when that one goes', () => {
    const first = vi.fn();
    const second = vi.fn();
    const leaveFirst = registerActions([{ name: 'page.test', label: () => 'First', run: first }]);
    const leaveSecond = registerActions([{ name: 'page.test', label: () => 'Second', run: second }]);
    expect(describeAction('page.test')?.label).toBe('Second');
    expect(listActions().filter((name) => name === 'page.test')).toHaveLength(1);

    leaveSecond();
    expect(pressAction('page.test')).toEqual({ ok: true });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    leaveFirst();
    expect(pressAction('page.test')).toMatchObject({ ok: false });
    expect(listActions()).not.toContain('page.test');
  });

  it('keeps the last one when the first goes away before it', () => {
    const leaveFirst = registerActions([{ name: 'page.test', label: () => 'First', run: () => {} }]);
    const leaveSecond = registerActions([{ name: 'page.test', label: () => 'Second', run: () => {} }]);
    leaveFirst();
    expect(describeAction('page.test')?.label).toBe('Second');
    leaveSecond();
  });
});
