import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { createEarthScene } from '../map/earthScene';
import { buildAgents } from '../map/mapModel';
import { EarthGlobe, pinsFor, satellitesFor } from '../overview/EarthGlobe';

vi.mock('../map/earthScene', () => ({ createEarthScene: vi.fn() }));

const dispose = vi.fn();
const loadThree = () => Promise.resolve({});
const canvas = () => document.querySelector('canvas')!;
const phase = () => document.querySelector('[data-phase]')!.getAttribute('data-phase');
const report = (state: 'loading' | 'ready' | 'failed') =>
  act(() => vi.mocked(createEarthScene).mock.lastCall![2](state));

beforeEach(() => {
  dispose.mockClear();
  vi.mocked(createEarthScene).mockReset().mockReturnValue({ render: vi.fn(), dispose });
});
afterEach(() => vi.restoreAllMocks());

const withWebgl = () =>
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getExtension: () => null } as never);

const agents = buildAgents();
const spies = { onHarness: vi.fn(), onTask: vi.fn(), onMachine: vi.fn() };
const globe = () => <EarthGlobe agents={agents} tasks={DEMO_SNAPSHOT.tasks} reduced loadThree={loadThree} {...spies} />;

describe('what the globe shows', () => {
  it('pins only harnesses with a public city; every harness rides with a machine', () => {
    const pinned = pinsFor(agents).map((pin) => pin.agent.id);
    expect(pinned).toContain('claude');
    expect(pinned).not.toContain('antigravity');
    withWebgl();
    render(globe());
    for (const agent of agents) {
      expect(document.querySelector(`[data-machine="${agent.place}"]`)).toHaveTextContent(agent.name);
    }
  });

  it('puts open work in orbit, running first, and flags what needs the owner', () => {
    const sats = satellitesFor(DEMO_SNAPSHOT.tasks, agents);
    expect(sats.length).toBeGreaterThan(0);
    expect(sats.every((sat) => sat.task.status !== 'done')).toBe(true);
    expect(sats[0]!.task.status).toBe('in-progress');
    expect(sats.some((sat) => sat.tone === 'wait')).toBe(true);
  });

  it('opens a harness, a task and a machine', () => {
    withWebgl();
    render(globe());
    fireEvent.click(document.querySelector('[data-pin="claude"]')!);
    expect(spies.onHarness).toHaveBeenCalledWith('claude');
    fireEvent.click(document.querySelector('[data-machine="Rig"]')!);
    expect(spies.onMachine).toHaveBeenCalledWith('Rig');
    fireEvent.click(document.querySelector('[data-sat]')!);
    expect(spies.onTask).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeEnabled();
  });
});

describe('EarthGlobe', () => {
  it('says so when there is no WebGL', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(globe());
    expect(screen.getByText(/3D is off here/)).toBeInTheDocument();
  });

  it('leaves plain scrolling to the page and zooms only on a pinch', () => {
    withWebgl();
    render(globe());
    const surface = canvas().parentElement!;
    // fireEvent returns false when the handler took the event away from the page.
    expect(fireEvent.wheel(surface, { deltaY: 100 })).toBe(true);
    expect(fireEvent.wheel(surface, { deltaY: 100, ctrlKey: true })).toBe(false);
  });

  it('stops its frames and frees the scene when it leaves', async () => {
    withWebgl();
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const view = render(globe());
    await act(loadThree);
    view.unmount();
    expect(cancel).toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('stays failed when the land picture is missing, even after the rest loads', async () => {
    withWebgl();
    render(globe());
    await act(loadThree);
    report('failed');
    report('ready');
    expect(phase()).toBe('failed');
  });

  it('builds a new scene when the graphics context comes back', async () => {
    withWebgl();
    render(globe());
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
