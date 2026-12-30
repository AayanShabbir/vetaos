import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEarthScene } from './earthScene';
import { viewFor, MapEarth } from './MapEarth';
import { askStop, getMap, resetMap, selectRun, showAll, stopBranch, toolOf } from './mapStore';

vi.mock('./earthScene', () => ({ createEarthScene: vi.fn() }));

const dispose = vi.fn();
const loadThree = () => Promise.resolve({});
const canvas = () => document.querySelector('canvas')!;
const phase = () => document.querySelector('[data-phase]')!.getAttribute('data-phase');
const report = (state: 'loading' | 'ready' | 'failed') =>
  act(() => vi.mocked(createEarthScene).mock.lastCall![2](state));

beforeEach(() => {
  resetMap();
  dispose.mockClear();
  vi.mocked(createEarthScene).mockReset().mockReturnValue({ render: vi.fn(), dispose });
});
afterEach(() => vi.restoreAllMocks());

const withWebgl = () =>
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getExtension: () => null } as never);

describe('viewFor', () => {
  it('shows open work after the picked run was stopped', () => {
    selectRun('logs');
    stopBranch('logs');
    showAll();
    expect(viewFor(getMap()).lon).toBe(toolOf('claude').place.lon);
  });

  it('counts a repeat pick, but not a stop question, as a reason to turn', () => {
    selectRun('fix');
    const { turn } = getMap();
    askStop('fix');
    expect(getMap().turn).toBe(turn);
    selectRun('fix');
    expect(getMap().turn).toBe(turn + 1);
  });
});

describe('MapEarth', () => {
  it('says so when there is no WebGL', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(<MapEarth workspace={false} reduced loadThree={loadThree} />);
    expect(screen.getByText(/3D is off here/)).toBeInTheDocument();
  });

  it('stops its frames and frees the scene when it leaves', async () => {
    withWebgl();
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const view = render(<MapEarth workspace={false} reduced loadThree={loadThree} />);
    await act(loadThree);
    view.unmount();
    expect(cancel).toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('stays failed when the land picture is missing, even after the rest loads', async () => {
    withWebgl();
    render(<MapEarth workspace={false} reduced loadThree={loadThree} />);
    await act(loadThree);
    report('failed');
    report('ready');
    expect(phase()).toBe('failed');
  });

  it('builds a new scene when the graphics context comes back', async () => {
    withWebgl();
    render(<MapEarth workspace={false} reduced loadThree={loadThree} />);
    await act(loadThree);
    report('ready');
    act(() => void canvas().dispatchEvent(new Event('webglcontextlost')));
    expect(phase()).toBe('failed');
    act(() => void canvas().dispatchEvent(new Event('webglcontextrestored')));
    await act(loadThree);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(createEarthScene).toHaveBeenCalledTimes(2);
    report('ready');
    expect(phase()).toBe('ready');
  });
});
