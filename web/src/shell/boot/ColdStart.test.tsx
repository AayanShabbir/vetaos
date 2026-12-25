import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColdStart, type BootCheck, type BootOutcome, type BootResult, type ColdStartProps } from '.';
import { setCalmMotion } from '../../motion';
import { dayGreeting, greet, saveOwnerName } from './bootPlan';

const EVENING = new Date(2026, 0, 15, 20, 10);
const check = (id: string, run: BootCheck['run'] = async () => 'ok'): BootCheck => ({ id, label: `Check ${id}`, run });
const never = () => new Promise<'ok'>(() => {});

let reduced = false;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  setCalmMotion(false);
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function show(props: Partial<ColdStartProps> = {}) {
  const onDone = vi.fn<(outcome: BootOutcome) => void>();
  const pressed = vi.fn();
  const view = render(
    <StrictMode>
      <h1>Today</h1>
      <button onClick={pressed}>App button</button>
      <ColdStart checks={[check('a'), check('b')]} now={EVENING} onDone={onDone} {...props} />
    </StrictMode>,
  );
  return { onDone, pressed, ...view };
}
const boot = () => screen.queryByTestId('cold-start');

describe('ColdStart', () => {
  it('takes 2.6 s in full, then the app is free and the page heading has focus', async () => {
    const { onDone } = show();
    expect(boot()).toHaveAttribute('data-plan', 'full');
    await wait(2100);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await wait(200);
    expect(screen.getByRole('status')).toHaveTextContent('Systems online. Good evening, operator.');
    await wait(299);
    expect(boot()).toBeInTheDocument();
    await wait(1);
    expect(boot()).toBeNull();
    expect(screen.getByRole('heading', { name: 'Today' })).toHaveFocus();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone.mock.calls[0]![0]).toMatchObject({ skipped: false, checks: [{ state: 'ok' }, { state: 'ok' }] });
  });

  it('is full once a day and 0.6 s after that', async () => {
    show().unmount();
    const { onDone, unmount } = show();
    expect(boot()).toHaveAttribute('data-plan', 'short');
    await wait(599);
    expect(onDone).not.toHaveBeenCalled();
    await wait(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    unmount();
    show({ now: new Date(2026, 0, 16, 0, 5) });
    expect(boot()).toHaveAttribute('data-plan', 'full');
    await wait(0);
  });

  it('asks each check once and prints the answer only when it is there', async () => {
    const run = vi.fn(async () => 'ok' as const);
    show({ checks: [check('a', run), check('slow', never)] });
    await wait(700);
    expect(screen.queryByText('ok')).toBeNull();
    await wait(200);
    expect(screen.getAllByText('ok')).toHaveLength(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('is not held up by a slow check, and does not call it healthy', async () => {
    const { onDone } = show({ checks: [check('a'), check('slow', never)] });
    await wait(2300);
    expect(screen.getByText(/still checking$/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Online, 1 still checking. Good evening, operator.');
    await wait(300);
    expect(boot()).toBeNull();
    expect(onDone.mock.calls[0]![0].checks[1]).toMatchObject({ state: 'pending', ms: null });
  });

  it('counts an answer of off, a rejection and a thrown error as faults', async () => {
    show({
      checks: [
        check('ok'),
        check('off', async () => 'off'),
        check('rejects', () => Promise.reject(new Error('no'))),
        check('throws', () => {
          throw new Error('no');
        }),
      ],
    });
    await wait(2300);
    expect(screen.getByRole('status')).toHaveTextContent(/^▲ Online with 3 faults\.$/);
    expect(screen.getAllByText('off')).toHaveLength(3);
  });

  it('is skipped by a key that the covered app never sees', async () => {
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    const { onDone } = show();
    await wait(100);
    fireEvent.keyDown(document.body, { key: '1', repeat: true });
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: '1' });
    expect(boot()).toBeNull();
    expect(behind).not.toHaveBeenCalled();
    expect(onDone.mock.calls[0]![0].skipped).toBe(true);
    fireEvent.keyDown(document.body, { key: '1' });
    expect(behind).toHaveBeenCalledTimes(1);
    await wait(3000);
    expect(onDone).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', behind);
  });

  it('is skipped by a click', async () => {
    const { onDone, pressed } = show();
    await wait(0);
    fireEvent.click(boot()!);
    expect(onDone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('App button'));
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it.each(['auto', 'full', 'short'] as const)('is short and marked for fades when calm, with mode %s', async (mode) => {
    setCalmMotion(true);
    const { onDone } = show({ mode });
    expect(boot()).toHaveAttribute('data-plan', 'short');
    expect(boot()).toHaveAttribute('data-calm');
    await wait(600);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('has a fade for every part that travels, for calm', () => {
    const css = readFileSync('src/shell/boot/ColdStart.module.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const frames = [...css.matchAll(/@keyframes (\w+) \{([\s\S]*?)\n\}/g)];
    const travel = frames.filter(([, , body]) => /transform|clip-path/.test(body!)).map(([, name]) => name!);
    expect(travel).toEqual(expect.arrayContaining(['strike', 'up', 'down', 'open']));
    const moving = new RegExp(`animation[^;]*\\b(${travel.join('|')})\\b`);
    const rules = [...css.matchAll(/^(\.[^{@]+)\{([^}]*)\}/gm)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body! }));
    const calm = rules.filter(({ selector, body }) => selector.includes('[data-calm]') && /animation/.test(body));
    for (const { body } of calm) expect(body).not.toMatch(moving);
    // `.down` is the second half of `.line` and carries that class too.
    const parts = rules.filter(({ body }) => moving.test(body)).map(({ selector }) => (selector === '.down' ? '.line' : selector));
    expect(parts.length).toBeGreaterThan(3);
    for (const part of parts) expect(calm.some(({ selector }) => selector.includes(`[data-calm] ${part}`)), part).toBe(true);
    expect(calm.find(({ selector }) => selector.endsWith('.check'))?.body).not.toContain('--row');
  });

  it('hands a late answer to the shell, also after it has left the page', async () => {
    const onLate = vi.fn<(result: BootResult) => void>();
    const slow = () => new Promise<'ok'>((resolve) => setTimeout(() => resolve('ok'), 5000));
    const { onDone, unmount } = show({ checks: [check('a'), check('slow', slow)], onLate });
    await wait(2600);
    expect(onDone.mock.calls[0]![0].checks[1]!.state).toBe('pending');
    unmount();
    expect(onLate).not.toHaveBeenCalled();
    await wait(3000);
    expect(onLate).toHaveBeenCalledTimes(1);
    expect(onLate.mock.calls[0]![0]).toMatchObject({ id: 'slow', label: 'Check slow', state: 'ok' });
    expect(onLate.mock.calls[0]![0].ms).toBeGreaterThan(4000);
  });

  it('is one quiet line over a usable app with reduced motion', async () => {
    reduced = true;
    const { onDone, pressed } = show({ mode: 'full' });
    expect(boot()).toHaveAttribute('data-plan', 'line');
    expect(document.querySelector('svg')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Today' })).toHaveFocus();
    await wait(0);
    expect(screen.getByRole('status')).toHaveTextContent('Systems online. Good evening, operator.');
    fireEvent.click(screen.getByText('App button'));
    expect(pressed).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('takes the name from local settings, and a prop wins over it', async () => {
    saveOwnerName('  Ada ');
    const first = show({ mode: 'short' });
    await wait(200);
    expect(screen.getByRole('status')).toHaveTextContent('Good evening, Ada.');
    first.unmount();
    show({ mode: 'short', name: ' ' });
    await wait(200);
    expect(screen.getByRole('status')).toHaveTextContent('Good evening, operator.');
  });

  it('has a face slot that is empty by default', async () => {
    const first = show();
    await wait(0);
    expect(screen.queryByText('face')).toBeNull();
    first.unmount();
    show({ renderFace: () => <i>face</i> });
    await wait(0);
    expect(screen.getByText('face')).toBeInTheDocument();
  });

  it('waits for a heading that loads after the start', async () => {
    render(<ColdStart checks={[]} now={EVENING} mode="short" />);
    await wait(600);
    const heading = document.createElement('h1');
    heading.textContent = 'Late screen';
    document.body.append(heading);
    await wait(0);
    expect(heading).toHaveFocus();
    heading.remove();
  });
});

describe('greeting', () => {
  it.each([
    [4, 'Working late'],
    [5, 'Good morning'],
    [11, 'Good morning'],
    [12, 'Good afternoon'],
    [17, 'Good afternoon'],
    [18, 'Good evening'],
    [22, 'Good evening'],
    [23, 'Working late'],
    [0, 'Working late'],
  ])('at %i:59 says %s', (hour, words) => {
    expect(dayGreeting(new Date(2026, 0, 15, hour, 59))).toBe(words);
  });

  it('says one fault in the singular and claims nothing without checks', () => {
    expect(greet(['off', 'ok'], 'x', EVENING)).toEqual({ state: 'Online with 1 fault.', hello: null });
    expect(greet([], 'x', EVENING)).toEqual({ state: null, hello: 'Good evening, x.' });
  });
});
