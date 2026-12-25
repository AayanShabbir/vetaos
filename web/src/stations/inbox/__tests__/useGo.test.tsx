import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGo } from '../useGo';

const station = { openPlace: vi.fn(), openAthena: vi.fn() };
const engine = { jumpToPipelineWorkspace: vi.fn() };
vi.mock('../../../shell/useStation', () => ({ useStation: () => station }));
vi.mock('../../../data/engineStore', () => ({ useEngine: () => engine }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

const addRow = () => {
  const row = document.createElement('button');
  row.className = 'row';
  const press = vi.fn();
  row.addEventListener('click', press);
  document.body.append(row);
  return { row, press };
};

it('waits for the row of the next screen, then picks it once', () => {
  const { result } = renderHook(useGo);
  result.current({ path: '/engine/plan', row: '.row' });
  expect(station.openPlace).toHaveBeenCalledWith('/engine/plan');
  act(() => void vi.advanceTimersByTime(500));
  const { row, press } = addRow();
  act(() => void vi.advanceTimersByTime(5000));
  expect(press).toHaveBeenCalledOnce();
  expect(row).toHaveFocus();
});

it('gives up on a row that never comes', () => {
  const { result } = renderHook(useGo);
  result.current({ path: '/life', row: '.row' });
  act(() => void vi.advanceTimersByTime(10_000));
  const { press } = addRow();
  act(() => void vi.advanceTimersByTime(10_000));
  expect(press).not.toHaveBeenCalled();
});

it.each(['pointerDown', 'keyDown', 'wheel'] as const)(
  'takes nothing from the owner after a %s on the next screen',
  (input) => {
    const { result } = renderHook(useGo);
    result.current({ path: '/engine/plan', row: '.row' });
    act(() => void vi.advanceTimersByTime(500));
    fireEvent[input](document.body);
    const { row, press } = addRow();
    act(() => void vi.advanceTimersByTime(5000));
    expect(press).not.toHaveBeenCalled();
    expect(row).not.toHaveFocus();
    expect(vi.getTimerCount()).toBe(0);
  },
);

it('shows the part of the screen that has the row, once, and then picks the row', () => {
  const tab = document.createElement('button');
  tab.className = 'tab';
  const turn = vi.fn();
  tab.addEventListener('click', turn);
  document.body.append(tab);
  const { result } = renderHook(useGo);
  result.current({ path: '/engine/overview', via: '.tab', row: '.row' });
  act(() => void vi.advanceTimersByTime(500));
  const { press } = addRow();
  act(() => void vi.advanceTimersByTime(500));
  expect(turn).toHaveBeenCalledOnce();
  expect(press).toHaveBeenCalledOnce();
});

it('goes on waiting while the key of the jump is still held down', () => {
  const { result } = renderHook(useGo);
  result.current({ path: '/engine/plan', row: '.row' });
  fireEvent.keyDown(document.body, { key: 'Enter', repeat: true });
  const { press } = addRow();
  act(() => void vi.advanceTimersByTime(500));
  expect(press).toHaveBeenCalledOnce();
});

it('lets a newer jump from another screen end the wait', () => {
  renderHook(useGo).result.current({ path: '/engine/plan', row: '.row' });
  renderHook(useGo).result.current({ path: '/life' });
  const { press } = addRow();
  act(() => void vi.advanceTimersByTime(5000));
  expect(press).not.toHaveBeenCalled();
});

it('opens Veta, the right workspace and the right part of Life', () => {
  const { result } = renderHook(useGo);
  result.current({ path: '', veta: true });
  expect(station.openAthena).toHaveBeenCalledOnce();
  expect(station.openPlace).not.toHaveBeenCalled();
  result.current({ path: '/engine/approval', task: { workspaceId: 'w', id: 't' } });
  expect(engine.jumpToPipelineWorkspace).toHaveBeenCalledWith('w', 't');
  // A bare /life goes back to Today, so the part is in the address.
  result.current({ path: '/life?life=goals' });
  expect(station.openPlace).toHaveBeenLastCalledWith('/life?life=goals');
});
