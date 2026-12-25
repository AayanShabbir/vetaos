import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGo } from '../useGo';

const station = { openPlace: vi.fn(), openAthena: vi.fn(), selectSubTab: vi.fn() };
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

it('opens Veta, the right workspace and the right part of Life', () => {
  const { result } = renderHook(useGo);
  result.current({ path: '', veta: true });
  expect(station.openAthena).toHaveBeenCalledOnce();
  expect(station.openPlace).not.toHaveBeenCalled();
  result.current({ path: '/engine/approval', task: { workspaceId: 'w', id: 't' } });
  expect(engine.jumpToPipelineWorkspace).toHaveBeenCalledWith('w', 't');
  result.current({ path: '/life', lifeTab: 'goals' });
  expect(station.selectSubTab).toHaveBeenCalledWith('life', 'goals');
});
