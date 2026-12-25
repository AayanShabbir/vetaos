import { act, createRef } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reactor, type ReactorHandle } from './Reactor';
import { createReactorScene, type ReactorScene } from './reactorScene';
import type { ReactorState, ReactorTool } from './types';

vi.mock('./reactorScene', () => ({ createReactorScene: vi.fn() }));

const scene = {
  update: vi.fn(),
  setReducedMotion: vi.fn(),
  resize: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  dispose: vi.fn(),
  pulse: vi.fn(),
  choose: vi.fn(),
  lean: vi.fn(),
  toolAt: vi.fn(() => null),
  setPalette: vi.fn(),
  stats: vi.fn(),
} satisfies ReactorScene;
const loadThree = () => Promise.resolve({});

const tool = (id: string, over: Partial<ReactorTool> = {}): ReactorTool => ({
  id,
  name: id.toUpperCase(),
  share: 0.5,
  active: 2,
  eventsPerSecond: 3,
  state: 'running',
  lastEventAt: null,
  limitLeft: 0.4,
  ...over,
});
const state: ReactorState = {
  source: { state: 'sample', asOf: '2026-12-25T14:32:00Z' },
  tools: [
    tool('a'),
    tool('b', { state: 'waiting' }),
    tool('c', { state: 'unknown', share: null, active: Number.NaN, limitLeft: null }),
  ],
  stages: { waiting: 1, running: 2, checking: 3, needsYou: 1, doneToday: 47 },
  alive: 4,
};
const onSelect = vi.fn();
const show = async (over: Partial<Parameters<typeof Reactor>[0]> = {}) => {
  const view = render(
    <Reactor state={state} reduced={false} onSelect={onSelect} loadThree={loadThree} {...over} />,
  );
  await act(async () => {});
  return view;
};
const phase = () => screen.getByTestId('reactor').dataset.phase;
const stage = () => screen.getByRole('listbox', { hidden: true });
const picked = () =>
  stage().querySelector('[aria-selected="true"]')?.getAttribute('data-tool') ?? null;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createReactorScene).mockReset().mockReturnValue(scene);
});
afterEach(() => vi.restoreAllMocks());

describe('what the reactor says without the picture', () => {
  it('answers the three questions, with the source', async () => {
    await show();
    const needs = screen.getByText('B needs you.');
    // Before the rest, with a shape beside the colour.
    expect(needs.closest('p')).toHaveTextContent(/^B needs you\. Working: 2 runs on A\.$/);
    expect(needs.parentElement!.querySelector('svg[data-state="waiting"]')).not.toBeNull();
    expect(screen.queryByText('Nothing is wrong')).toBeNull();
    expect(screen.getByText('SAMPLE')).toBeInTheDocument();
    expect(screen.getByText('Done today').nextSibling).toHaveTextContent('47');
  });

  it('has a key with a drawing for each mark that a reading has drawn, and no other', async () => {
    const signs = () =>
      [...document.querySelectorAll('[id$="-facts"] svg')].map(
        (drawing) => drawing.parentElement!.textContent,
      );
    const view = await show();
    expect(signs()).toEqual([
      'Length share of today',
      'One tick 1%',
      'Lines active runs',
      'Brightness events a second',
    ]);
    const tools = state.tools.map((item) => ({ ...item, eventsPerSecond: Number.NaN }));
    view.rerender(
      <Reactor
        state={{ ...state, tools }}
        reduced={false}
        onSelect={onSelect}
        loadThree={loadThree}
      />,
    );
    expect(signs()).not.toContain('Brightness events a second');
    expect(signs()).toHaveLength(3);
  });

  it('does not say that all is well now from an old reading', async () => {
    const tools = [tool('a')];
    await show({
      state: { ...state, tools, stages: null, source: { state: 'stale', asOf: null } },
    });
    expect(screen.getByText('Nothing was wrong then')).toBeInTheDocument();
    expect(screen.queryByText('Nothing is wrong')).toBeNull();
  });

  it('has every tool in a table, with unknown as unknown', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    const row = within(screen.getByRole('table')).getByRole('button', { name: 'C' }).closest('tr')!;
    expect(row).toHaveTextContent('Not known');
    expect(row).not.toHaveTextContent('0%');
  });

  it('shows the table when there is no WebGL2', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(createReactorScene).mockImplementation(() => {
      throw new Error('WebGL2 is not available');
    });
    await show();
    expect(phase()).toBe('failed');
    expect(screen.getByRole('table')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('3D is off here');
  });
});

describe('the layout', () => {
  /** A page that lays the reactor out as the style sheet does, and tells it when a size changes. */
  function page(width: number, height: number) {
    const watchers = new Set<() => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly tell: () => void) {
          watchers.add(tell);
        }
        observe() {}
        disconnect() {
          watchers.delete(this.tell);
        }
      },
    );
    const widthOf = (element: Element) => {
      if (element.getAttribute('role') !== 'listbox') return width;
      const root = screen.getByTestId('reactor').dataset;
      const table = !document.querySelector('[id$="-table"]')!.hasAttribute('hidden');
      const room = width - (root.beside === undefined ? 0 : 288);
      return table && root.stacked === undefined ? room - 664 : room;
    };
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return widthOf(this);
    });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(height);
    return () => act(() => watchers.forEach((tell) => tell()));
  }
  const look = () => {
    const { beside, stacked, marks } = screen.getByTestId('reactor').dataset;
    return JSON.stringify([beside, stacked, marks, screen.queryByRole('table') !== null]);
  };
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [1400, 500],
    [1330, 420],
    [900, 700],
    [520, 500],
    [3400, 1370],
  ])('settles at once in a panel of %i x %i', async (width, height) => {
    const measure = page(width, height);
    await show();
    measure();
    const first = look();
    for (let i = 0; i < 6; i += 1) {
      measure();
      expect(look()).toBe(first);
    }
  });

  it('shows no words beside the ring in `compact`, but keeps every fact for a reader', async () => {
    page(360, 360);
    await show({ compact: true });
    expect(screen.queryByRole('button', { name: 'Table' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('SAMPLE')).toBeVisible();
    expect(stage()).toHaveTextContent('?');
    expect(stage()).not.toHaveTextContent('Needs you');
    expect(
      screen.getByRole('option', { name: /^B, Needs you, active runs 2/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('B needs you.').closest('.sr-only')).not.toBeNull();
    fireEvent.keyDown(stage(), { key: 'ArrowRight' });
    expect(screen.getByText('Limit left: 40%').closest('.sr-only')).not.toBeNull();
    expect(screen.getAllByText('A').some((name) => !name.closest('.sr-only'))).toBe(true);
  });

  it('shows the table in `compact` when there is no picture', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await show({ compact: true, loadThree: () => Promise.reject(new Error('off')) });
    expect(screen.getByRole('table')).toBeVisible();
  });
});

describe('choosing a tool', () => {
  it('moves with the arrows, opens with Enter, clears with Escape', async () => {
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    await show();
    fireEvent.keyDown(stage(), { key: 'ArrowRight' });
    expect(picked()).toBe('a');
    expect(scene.choose).toHaveBeenLastCalledWith('a');
    fireEvent.keyDown(stage(), { key: 'ArrowLeft' });
    expect(picked()).toBe('c');
    fireEvent.keyDown(stage(), { key: 'Home' });
    expect(screen.getByText('Limit left: 40%')).toBeInTheDocument();
    fireEvent.keyDown(stage(), { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('a');
    fireEvent.keyDown(stage(), { key: 'Escape' });
    expect(picked()).toBeNull();
    // Those keys were for the reactor. The next Escape is for the shell.
    expect(outside).not.toHaveBeenCalled();
    fireEvent.keyDown(stage(), { key: 'Escape' });
    expect(outside).toHaveBeenCalledOnce();
    window.removeEventListener('keydown', outside);
  });

  it('opens a tool from its name', async () => {
    await show();
    fireEvent.click(stage().querySelector('[data-tool="b"]')!);
    expect(onSelect).toHaveBeenCalledWith('b');
  });
});

describe('the life of the picture', () => {
  it('gives the scene its data, events and motion setting', async () => {
    const ref = createRef<ReactorHandle>();
    const view = await show({ ref });
    expect(scene.update).toHaveBeenCalledWith(state);
    ref.current!.pulse('a', 'done');
    expect(scene.pulse).toHaveBeenCalledWith('a', 'done');
    view.rerender(<Reactor state={state} reduced onSelect={onSelect} loadThree={loadThree} />);
    expect(scene.setReducedMotion).toHaveBeenLastCalledWith(true);
  });

  it('stops drawing while the page is hidden', async () => {
    await show();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(scene.pause).toHaveBeenCalled();
    scene.resume.mockClear();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(scene.resume).toHaveBeenCalled();
  });

  it('shows the table when the context is lost, and starts again when it comes back', async () => {
    await show();
    const first = document.querySelector('canvas')!;
    const lost = new Event('webglcontextlost', { cancelable: true });
    fireEvent(first, lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(phase()).toBe('lost');
    expect(screen.getByRole('table')).toBeVisible();
    fireEvent(first, new Event('webglcontextrestored'));
    await act(async () => {});
    expect(phase()).toBe('ready');
    expect(scene.dispose).toHaveBeenCalledOnce();
    expect(document.querySelectorAll('canvas')).toHaveLength(1);
    expect(document.querySelector('canvas')).not.toBe(first);
  });

  it('frees a scene that fails after it was made', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    scene.update.mockImplementationOnce(() => {
      throw new Error('bad data');
    });
    await show();
    expect(phase()).toBe('failed');
    expect(scene.dispose).toHaveBeenCalledOnce();
  });

  it('frees the scene when it leaves', async () => {
    const view = await show();
    view.unmount();
    expect(scene.dispose).toHaveBeenCalledOnce();
    expect(document.querySelector('canvas')).toBeNull();
  });
});
