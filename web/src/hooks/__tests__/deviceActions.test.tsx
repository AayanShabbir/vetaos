import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';
import { registerDeviceActions } from '../../actions/deviceActions';
import { describeAction, pressAction, registerActions } from '../../actions/namedActions';
import { readMotionLevel, setCalmMotion } from '../../motion';
import { readSound, setMuted } from '../../sound';

const cleanups: (() => void)[] = [];

beforeEach(() => {
  localStorage.clear();
  cleanups.push(registerDeviceActions());
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  act(() => {
    setMuted(false);
    setCalmMotion(false);
  });
  localStorage.clear();
  document.documentElement.removeAttribute('data-motion');
});

async function openLine(text: string) {
  render(
    <MemoryRouter initialEntries={['/life']}>
      <AppRoutes />
    </MemoryRouter>,
  );
  fireEvent.keyDown(window, { key: ':' });
  await act(async () => {});
  fireEvent.change(screen.getByRole('combobox'), { target: { value: text } });
}
const enter = () => act(async () => void fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' }));
const say = () => document.getElementById('command-palette-say');
const palette = () => document.getElementById('command-palette');

describe('describeAction', () => {
  it('says what an action would do without doing it, and null for a name that is not here', () => {
    const run = vi.fn();
    cleanups.push(registerActions([{ name: 'test.stop', label: (id) => `Stop ${id}`, blocked: (id) => (id ? null : 'Say which one'), run }]));
    expect(describeAction('test.stop', 'a')).toEqual({ label: 'Stop a', blocked: null, outside: undefined });
    expect(describeAction('test.stop')).toEqual({ label: 'Stop ', blocked: 'Say which one', outside: undefined });
    expect(describeAction('test.none')).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});

describe('Enter in the command line', () => {
  it('asks twice for an action that does not say it stays in this window', async () => {
    const run = vi.fn();
    cleanups.push(registerActions([{ name: 'test.deploy', label: () => 'Send it away', run }]));
    await openLine('test.deploy');
    expect(say()).toHaveTextContent('Send it away.');
    await enter();
    expect(run).not.toHaveBeenCalled();
    expect(say()).toHaveTextContent('Press Enter again to go on.');
    await enter();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('needs one Enter for an action that says it stays in this window', async () => {
    const run = vi.fn();
    cleanups.push(registerActions([{ name: 'test.fold', label: () => 'Fold the list', outside: false, run }]));
    await openLine('test.fold');
    await enter();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('mutes with one Enter, says so, and offers the way back', async () => {
    await openLine('mute');
    expect(say()).toHaveTextContent('Turn the sound off.');
    await enter();
    expect(readSound().muted).toBe(true);
    expect(palette()).not.toHaveAttribute('open');
    expect(document.getElementById('device-notice')).toHaveTextContent('Sound is off.');
    expect(describeAction('sound.mute')?.label).toBe('Turn the sound on');
  });
});

describe('motion.set', () => {
  it('goes through the three levels and puts the still one on the page', async () => {
    await openLine('motion calm');
    await enter();
    expect(readMotionLevel()).toBe('calm');
    expect(document.documentElement).not.toHaveAttribute('data-motion');
    act(() => void pressAction('motion.set', 'still'));
    expect(readMotionLevel()).toBe('still');
    expect(document.documentElement).toHaveAttribute('data-motion', 'reduced');
    expect(document.getElementById('device-notice')).toHaveTextContent('Motion is still now.');
    act(() => void pressAction('motion.set', 'full'));
    expect(readMotionLevel()).toBe('full');
    expect(document.documentElement).not.toHaveAttribute('data-motion');
  });

  it('refuses a word it does not know, the level it has, and more motion than the computer allows', () => {
    expect(describeAction('motion.set', 'fast')?.blocked).toMatch(/full, calm or still/);
    expect(describeAction('motion.set', 'full')?.blocked).toBe('Motion is already full.');
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      expect(describeAction('motion.set', 'calm')?.blocked).toMatch(/Your computer asks for less motion/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
