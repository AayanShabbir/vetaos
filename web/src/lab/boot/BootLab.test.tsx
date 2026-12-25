import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import BootLab from '.';

let reduced = false;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  reduced = false;
  vi.stubGlobal('matchMedia', () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('fetch', async () => new Response('ok'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const press = (id: string) => fireEvent.click(screen.getByTestId(id));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const stillChecking = () => screen.getByText('Still checking').nextElementSibling;

it('starts again when Play is pressed while the quiet line is up', async () => {
  reduced = true;
  render(<BootLab />);
  press('boot-play');
  await wait(100);
  press('boot-play');
  expect(screen.getByTestId('cold-start')).toBeInTheDocument();
  await wait(2600);
  expect(screen.queryByTestId('cold-start')).toBeNull();
});

it('keeps the class of the value row while the value breaks and after', async () => {
  render(<BootLab />);
  const row = () => screen.getByText(/% used|link lost/).closest('div')!;
  const own = row().className;
  expect(own).not.toBe('');
  press('break');
  expect(row().className).toMatch(new RegExp(`^${own} .`));
  await wait(200);
  expect(row().className).toBe(own);
});

it('shows a late answer of the start it belongs to', async () => {
  render(<BootLab />);
  press('case-slow');
  press('boot-play');
  await wait(100);
  fireEvent.keyDown(document.body, { key: 'x' });
  await wait(1000);
  expect(stillChecking()).toHaveTextContent('1');
  await wait(8000);
  expect(stillChecking()).toHaveTextContent('0');
});

it('stops the sample timer when the page goes', async () => {
  const set = vi.spyOn(window, 'setTimeout');
  const clear = vi.spyOn(window, 'clearTimeout');
  const { unmount } = render(<BootLab />);
  press('case-slow');
  press('boot-play');
  await wait(2600);
  const slow = set.mock.results[set.mock.calls.findIndex(([, ms]) => ms === 8000)]!.value;
  expect(clear).not.toHaveBeenCalledWith(slow);
  unmount();
  expect(clear).toHaveBeenCalledWith(slow);
});
