import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BodyHologram } from '../BodyHologram';
import { sampleBody } from '../bodySample';
import type { BodyScene, BodySceneOptions } from '../bodyScene';
import { REGION_IDS, REGION_NAMES } from '../bodyTypes';

const NOW = Date.now();
const loadThree = () => Promise.resolve({});

function fakeScene() {
  const scene = {
    update: vi.fn(),
    setReducedMotion: vi.fn(),
    resize: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    dispose: vi.fn(),
    select: vi.fn(),
    look: vi.fn(),
    turnBy: vi.fn(),
    zoomBy: vi.fn(),
    regionAt: vi.fn(() => 'lats' as const),
    stats: vi.fn(),
  };
  let options: BodySceneOptions = {};
  const makeScene = vi.fn((_three: unknown, _canvas: HTMLCanvasElement, given: BodySceneOptions = {}) => {
    options = given;
    return scene as unknown as BodyScene;
  });
  return { scene, makeScene, options: () => options };
}

const withWebGL = () =>
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getExtension: () => null } as unknown as null);
const withoutWebGL = () => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

afterEach(() => vi.restoreAllMocks());

const rowOf = (name: string) => screen.getByRole('button', { name }).closest('tr')!;

describe('BodyHologram', () => {
  it('tells every fact in a table and says it is an estimate from a sample', async () => {
    withoutWebGL();
    const { container } = render(<BodyHologram state={sampleBody('push', NOW)} reduced={false} />);
    await screen.findByRole('status');
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(REGION_IDS.length + 1);
    expect(rowOf('Lower chest')).toHaveTextContent('93%22%18 h ago');
    expect(screen.getByText('SAMPLE')).toBeInTheDocument();
    expect(screen.getAllByText('estimate').length).toBeGreaterThan(0);
    expect(container).toHaveTextContent('Pulse 58 bpm · read');
    expect(container).toHaveTextContent('usual 38% to 62%');
    expect(container).not.toHaveTextContent(/injured/i);
  });

  it('names the view the body really stands in', async () => {
    withWebGL();
    const { makeScene, options } = fakeScene();
    render(<BodyHologram state={sampleBody('push', NOW)} reduced loadThree={loadThree} makeScene={makeScene} />);
    await waitFor(() => expect(makeScene).toHaveBeenCalled());
    act(() => options().onFrame?.({ pick: null, injured: [], zoom: 1, view: 'back' }));
    expect(screen.getByRole('button', { name: 'Back B' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('still names an injured muscle that is turned away', async () => {
    withWebGL();
    const { makeScene, options } = fakeScene();
    render(<BodyHologram state={sampleBody('injured', NOW)} reduced loadThree={loadThree} makeScene={makeScene} />);
    await waitFor(() => expect(makeScene).toHaveBeenCalled());
    act(() =>
      options().onFrame?.({
        pick: null,
        injured: [{ id: 'hamstrings', x: 10, y: 10, hidden: true }],
        zoom: 1,
        view: 'front',
      }),
    );
    const mark = screen.getByText(/Hamstrings injured/);
    const away = mark.querySelector('[data-away]')!;
    expect(mark).toBeVisible();
    expect(away).toHaveTextContent('on the far side');
    expect(away).toBeVisible();
    // Turned to the front again, the words "on the far side" go.
    act(() =>
      options().onFrame?.({
        pick: null,
        injured: [{ id: 'hamstrings', x: 10, y: 10, hidden: false }],
        zoom: 1,
        view: 'back',
      }),
    );
    expect(mark).toBeVisible();
    expect(away).not.toBeVisible();
  });

  it('writes Unknown, never 0, when nothing was read', async () => {
    withoutWebGL();
    const { container } = render(<BodyHologram state={sampleBody('unknown', NOW)} reduced={false} />);
    await screen.findByRole('status');
    expect(container).toHaveTextContent('UNKNOWN');
    expect(container).not.toHaveTextContent(/\d%/);
    expect(rowOf('Quads')).toHaveTextContent('UnknownUnknownUnknown');
  });

  it('stays readable without WebGL2', async () => {
    withoutWebGL();
    const { makeScene } = fakeScene();
    render(
      <BodyHologram state={sampleBody('push', NOW)} reduced={false} loadThree={loadThree} makeScene={makeScene} />,
    );
    expect(await screen.findByRole('status')).toHaveTextContent('3D is off here');
    expect(makeScene).not.toHaveBeenCalled();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('steps through muscles and turns the body from the keyboard', async () => {
    withWebGL();
    const { scene, makeScene } = fakeScene();
    const onSelect = vi.fn();
    render(
      <BodyHologram
        state={sampleBody('push', NOW)}
        reduced={false}
        loadThree={loadThree}
        makeScene={makeScene}
        onSelect={onSelect}
      />,
    );
    await waitFor(() => expect(scene.update).toHaveBeenCalled());
    const root = screen.getByTestId('body-hologram');
    fireEvent.keyDown(root, { key: ']' });
    expect(onSelect).toHaveBeenLastCalledWith(REGION_IDS[0]);
    expect(screen.getByTestId('body-label')).toHaveTextContent(REGION_NAMES[REGION_IDS[0]]);
    fireEvent.keyDown(root, { key: '[' });
    expect(onSelect).toHaveBeenLastCalledWith(REGION_IDS.at(-1));
    expect(scene.select).toHaveBeenLastCalledWith(REGION_IDS.at(-1));
    for (const [key, view] of [
      ['b', 'back'],
      ['s', 'side'],
      ['f', 'front'],
    ] as const) {
      fireEvent.keyDown(root, { key });
      expect(scene.look).toHaveBeenLastCalledWith(view);
    }
    fireEvent.keyDown(root, { key: 'Escape' });
    expect(onSelect).toHaveBeenLastCalledWith(null);
    // Leave browser shortcuts alone.
    scene.look.mockClear();
    fireEvent.keyDown(root, { key: 'f', metaKey: true });
    expect(scene.look).not.toHaveBeenCalled();
  });

  it('chooses the muscle under a click, and turns on a drag', async () => {
    withWebGL();
    const { scene, makeScene } = fakeScene();
    const { container } = render(
      <BodyHologram state={sampleBody('push', NOW)} reduced={false} loadThree={loadThree} makeScene={makeScene} />,
    );
    await waitFor(() => expect(scene.update).toHaveBeenCalled());
    const slot = container.querySelector('canvas')!.parentElement!;
    const at = (x: number) => ({ clientX: x, clientY: 50, button: 0, isPrimary: true, pointerId: 1 });
    fireEvent.pointerDown(slot, at(10));
    fireEvent.pointerUp(slot, at(10));
    expect(screen.getByTestId('body-label')).toHaveTextContent('Lats');
    fireEvent.pointerDown(slot, at(10));
    fireEvent.pointerMove(slot, at(60));
    fireEvent.pointerUp(slot, at(60));
    expect(scene.turnBy).toHaveBeenCalled();
    expect(screen.getByTestId('body-label')).toHaveTextContent('Lats');
  });

  it('passes new data and reduced motion on, stops when hidden, and lets go on unmount', async () => {
    withWebGL();
    const { scene, makeScene } = fakeScene();
    const props = { loadThree, makeScene };
    const view = render(<BodyHologram state={sampleBody('push', NOW)} reduced={false} {...props} />);
    await waitFor(() => expect(scene.update).toHaveBeenCalledTimes(1));
    const next = sampleBody('legs', NOW);
    view.rerender(<BodyHologram state={next} reduced {...props} />);
    expect(scene.update).toHaveBeenLastCalledWith(next);
    expect(scene.setReducedMotion).toHaveBeenLastCalledWith(true);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(scene.pause).toHaveBeenCalled();
    view.unmount();
    expect(scene.dispose).toHaveBeenCalledTimes(1);
  });

  it('starts again when a lost context comes back', async () => {
    withWebGL();
    const { scene, makeScene } = fakeScene();
    const { container } = render(
      <BodyHologram state={sampleBody('push', NOW)} reduced={false} loadThree={loadThree} makeScene={makeScene} />,
    );
    await waitFor(() => expect(makeScene).toHaveBeenCalledTimes(1));
    const canvas = container.querySelector('canvas')!;
    const lost = new Event('webglcontextlost', { cancelable: true });
    act(() => void canvas.dispatchEvent(lost));
    expect(lost.defaultPrevented).toBe(true);
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => void canvas.dispatchEvent(new Event('webglcontextrestored')));
    await waitFor(() => expect(makeScene).toHaveBeenCalledTimes(2));
    expect(scene.dispose).toHaveBeenCalledTimes(1);
  });

  it('marks an injury with a sign and a word, not only red', () => {
    withWebGL();
    const { makeScene } = fakeScene();
    render(
      <BodyHologram state={sampleBody('injured', NOW)} reduced={false} loadThree={loadThree} makeScene={makeScene} />,
    );
    expect(screen.getByText('▲ Hamstrings injured')).toBeInTheDocument();
    expect(rowOf('Hamstrings')).toHaveTextContent('▲ 36%');
  });

  it('turns to a view that was asked for before the scene was there', async () => {
    withWebGL();
    const { scene, makeScene } = fakeScene();
    let arrive: (three: unknown) => void = () => {};
    const slow = () => new Promise<unknown>((done) => (arrive = done));
    render(<BodyHologram state={sampleBody('push', NOW)} reduced loadThree={slow} makeScene={makeScene} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back B' }));
    expect(screen.getByRole('button', { name: 'Back B' })).toHaveAttribute('aria-pressed', 'true');
    await act(async () => arrive({}));
    expect(scene.look).toHaveBeenCalledTimes(1);
    expect(scene.look).toHaveBeenCalledWith('back');
  });

  it('writes Unknown and no strain word for a value that is not a number', () => {
    withWebGL();
    const { makeScene } = fakeScene();
    const state = sampleBody('push', NOW);
    state.regions = { ...state.regions, quads: { ...state.regions.quads, strain: Number.NaN } };
    render(<BodyHologram state={state} reduced initial="quads" loadThree={loadThree} makeScene={makeScene} />);
    expect(screen.getByTestId('body-label')).toHaveTextContent('StrainUnknown Recovery50%');
    expect(screen.getByTestId('body-label')).not.toHaveTextContent('High');
  });

  it('does not crash on a muscle it does not know', async () => {
    withoutWebGL();
    render(<BodyHologram state={sampleBody('push', NOW)} reduced initial={'foo' as 'lats'} />);
    await screen.findByRole('status');
    expect(screen.queryByTestId('body-label')).toBeNull();
  });

  const wheelOn = (container: HTMLElement) => {
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    container.querySelector('canvas')!.parentElement!.dispatchEvent(wheel);
    return wheel.defaultPrevented;
  };

  it('leaves the wheel to the page while there is no scene', async () => {
    withoutWebGL();
    const { container } = render(<BodyHologram state={sampleBody('push', NOW)} reduced />);
    await screen.findByRole('status');
    expect(wheelOn(container)).toBe(false);
  });

  it('lets go of the scene when it says it failed', async () => {
    withWebGL();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { scene, makeScene, options } = fakeScene();
    const { container } = render(
      <BodyHologram state={sampleBody('push', NOW)} reduced loadThree={loadThree} makeScene={makeScene} />,
    );
    await waitFor(() => expect(scene.update).toHaveBeenCalled());
    expect(wheelOn(container)).toBe(true);
    act(() => options().onFail?.(new Error('no body')));
    expect(screen.getByRole('status')).toHaveTextContent('3D is off here');
    expect(scene.dispose).toHaveBeenCalledTimes(1);
    expect(wheelOn(container)).toBe(false);
  });

  it.each([true, false])(
    'keeps its buttons on the stage and the usual range above the ladder (compact: %s)',
    (compact) => {
      withWebGL();
      const { makeScene } = fakeScene();
      render(
        <BodyHologram
          state={sampleBody('push', NOW)}
          reduced
          compact={compact}
          loadThree={loadThree}
          makeScene={makeScene}
        />,
      );
      // Life and Fitness move the heading of the panel over the figure. The buttons must not go with it.
      for (const name of ['Back B', 'Zoom in'])
        expect(screen.getByRole('button', { name }).closest('header')).toBeNull();
      const note = screen.getByText('usual 38% to 62%');
      expect(note.previousElementSibling).toHaveTextContent('54%');
      expect(note).not.toHaveAttribute('style');
    },
  );

  describe('a lost context', () => {
    /** Each canvas gets one context that remembers whether it was let go. */
    const contexts = () => {
      const made = new Map<HTMLCanvasElement, { lost: number }>();
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        const own = made.get(this) ?? { lost: 0 };
        made.set(this, own);
        return { getExtension: () => ({ loseContext: () => void (own.lost += 1) }) } as unknown as null;
      });
      return made;
    };
    const lose = (canvas: HTMLCanvasElement) =>
      act(() => void canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
    const restore = (canvas: HTMLCanvasElement) =>
      act(() => void canvas.dispatchEvent(new Event('webglcontextrestored')));

    it('is let go when it comes back, because the next try has a new canvas', async () => {
      const made = contexts();
      const { makeScene } = fakeScene();
      const { container } = render(
        <BodyHologram state={sampleBody('push', NOW)} reduced loadThree={loadThree} makeScene={makeScene} />,
      );
      await waitFor(() => expect(makeScene).toHaveBeenCalledTimes(1));
      const old = container.querySelector('canvas')!;
      lose(old);
      expect(made.get(old)?.lost ?? 0).toBe(0);
      restore(old);
      expect(made.get(old)?.lost).toBe(1);
      await waitFor(() => expect(makeScene).toHaveBeenCalledTimes(2));
      expect(container.querySelector('canvas')).not.toBe(old);
    });

    it('is let go when it comes back after the hologram has left the page', async () => {
      const made = contexts();
      const { makeScene } = fakeScene();
      const { container, unmount } = render(
        <BodyHologram state={sampleBody('push', NOW)} reduced loadThree={loadThree} makeScene={makeScene} />,
      );
      await waitFor(() => expect(makeScene).toHaveBeenCalledTimes(1));
      const old = container.querySelector('canvas')!;
      lose(old);
      unmount();
      restore(old);
      expect(made.get(old)?.lost).toBe(1);
      expect(makeScene).toHaveBeenCalledTimes(1);
    });
  });

  it('moves to a new canvas when the size changes between full and compact, both ways', async () => {
    withWebGL();
    const { scene, makeScene } = fakeScene();
    const show = (compact: boolean) => (
      <BodyHologram
        state={sampleBody('push', NOW)}
        reduced
        compact={compact}
        loadThree={loadThree}
        makeScene={makeScene}
      />
    );
    const { container, rerender } = render(show(false));
    await waitFor(() => expect(makeScene).toHaveBeenCalledTimes(1));
    for (const [turn, compact] of [true, false].entries()) {
      rerender(show(compact));
      await waitFor(() => expect(makeScene).toHaveBeenCalledTimes(turn + 2));
      expect(scene.dispose).toHaveBeenCalledTimes(turn + 1);
      expect(container.querySelectorAll('canvas')).toHaveLength(1);
      expect(makeScene.mock.lastCall![1]).toBe(container.querySelector('canvas'));
    }
  });

  describe('a choice kept by the screen around it', () => {
    it('moves the label and the leader line, and nothing else moves them', async () => {
      withWebGL();
      const { scene, makeScene } = fakeScene();
      const onSelect = vi.fn();
      const show = (chosen: 'quads' | 'calves' | null) => (
        <BodyHologram
          state={sampleBody('push', NOW)}
          reduced
          compact
          initial="neck"
          chosen={chosen}
          onSelect={onSelect}
          loadThree={loadThree}
          makeScene={makeScene}
        />
      );
      const { container, rerender } = render(show('quads'));
      await waitFor(() => expect(scene.select).toHaveBeenLastCalledWith('quads'));
      expect(screen.getByTestId('body-label')).toHaveTextContent('Quads');
      rerender(show('calves'));
      expect(scene.select).toHaveBeenLastCalledWith('calves');
      expect(screen.getByTestId('body-label')).toHaveTextContent('Calves');
      expect(onSelect).not.toHaveBeenCalled();

      // A press on the body asks. The screen has not agreed yet, so nothing moves.
      const slot = container.querySelector('canvas')!.parentElement!;
      const at = { clientX: 10, clientY: 10, button: 0, isPrimary: true, pointerId: 1 };
      fireEvent.pointerDown(slot, at);
      fireEvent.pointerUp(slot, at);
      expect(onSelect).toHaveBeenCalledExactlyOnceWith('lats');
      expect(screen.getByTestId('body-label')).toHaveTextContent('Calves');
      expect(scene.select).toHaveBeenLastCalledWith('calves');
      // The keys step on from the choice of the screen.
      fireEvent.keyDown(screen.getByTestId('body-hologram'), { key: '[' });
      expect(onSelect).toHaveBeenLastCalledWith('adductors');

      rerender(show(null));
      expect(screen.queryByTestId('body-label')).toBeNull();
      expect(scene.select).toHaveBeenLastCalledWith(null);
    });
  });

  describe('without 3D', () => {
    it.each([true, false])('still names every injury, also one it cannot rank (compact: %s)', async (compact) => {
      withoutWebGL();
      const state = sampleBody('injured', NOW);
      state.regions = { ...state.regions, neck: { ...state.regions.neck, strain: null, injured: true } };
      render(<BodyHologram state={state} reduced compact={compact} />);
      await screen.findByRole('status');
      const list = within(screen.getByRole('list', { name: 'Injured' }));
      expect(list.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        '▲ Neck injured, strain Unknown',
        '▲ Front delts injured, strain 82%',
        '▲ Hamstrings injured, strain 36%',
      ]);
    });

    it('has no injury list on a healthy body', async () => {
      withoutWebGL();
      render(<BodyHologram state={sampleBody('push', NOW)} reduced compact />);
      await screen.findByRole('status');
      expect(screen.queryByRole('list', { name: 'Injured' })).toBeNull();
    });

    it('takes away the buttons and keys that turn the body, and keeps those that choose a muscle', async () => {
      withoutWebGL();
      render(<BodyHologram state={sampleBody('push', NOW)} reduced />);
      await screen.findByRole('status');
      for (const name of ['Front F', 'Side S', 'Back B', 'Zoom out', 'Zoom in'])
        expect(screen.queryByRole('button', { name })).toBeNull();
      const root = screen.getByTestId('body-hologram');
      for (const key of ['f', 's', 'b']) expect(fireEvent.keyDown(root, { key })).toBe(true); // not used up
      expect(fireEvent.keyDown(root, { key: ']' })).toBe(false);
      expect(rowOf('Neck')).toHaveAttribute('aria-selected', 'true');
    });

    it('still shows the numbers of the chosen muscle in the compact form', async () => {
      withoutWebGL();
      render(<BodyHologram state={sampleBody('push', NOW)} reduced compact chosen="calves" />);
      await screen.findByRole('status');
      expect(screen.getByTestId('body-label')).toHaveTextContent('Calves');
      expect(screen.getByTestId('body-label')).toHaveTextContent('Recovery90%');
    });
  });

  describe('compact', () => {
    it('shows only the figure, its view buttons, its label and the gauges, and keeps every fact for a screen reader', async () => {
      withWebGL();
      const { scene, makeScene } = fakeScene();
      const { container } = render(
        <BodyHologram
          state={sampleBody('push', NOW)}
          reduced
          compact
          initial="lats"
          loadThree={loadThree}
          makeScene={makeScene}
        />,
      );
      await waitFor(() => expect(scene.update).toHaveBeenCalled());
      expect(
        screen.getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent),
      ).toEqual(['Front F', 'Side S', 'Back B', 'Zoom out', 'Zoom in']);
      expect(screen.getByTestId('body-source')).toHaveTextContent('SAMPLE · estimate');
      expect(screen.getByTestId('body-label')).toHaveTextContent('Lats');
      expect(container).toHaveTextContent('usual 38% to 62%');
      const table = screen.getByRole('table');
      expect(table).toHaveClass('sr-only');
      expect(within(table).getAllByRole('row')).toHaveLength(REGION_IDS.length + 1);
      expect(within(table).getByRole('row', { name: /Lower chest/ })).toHaveTextContent('93%22%18 h ago');
      // No room for the age of the pulse, so no pulse is drawn.
      expect(container).not.toHaveTextContent('Pulse');
      expect(scene.update.mock.lastCall![0]).toMatchObject({ heart: undefined });
    });

    it('takes the wheel only when it has the focus, so the screen around it still scrolls', async () => {
      withWebGL();
      const { scene, makeScene } = fakeScene();
      const { container } = render(
        <BodyHologram state={sampleBody('push', NOW)} reduced compact loadThree={loadThree} makeScene={makeScene} />,
      );
      await waitFor(() => expect(scene.update).toHaveBeenCalled());
      expect(wheelOn(container)).toBe(false);
      act(() => screen.getByTestId('body-hologram').focus());
      expect(wheelOn(container)).toBe(true);
      expect(scene.zoomBy).toHaveBeenCalledTimes(1);
    });

    it('says how old a stale reading is, with and without a chosen muscle', async () => {
      withWebGL();
      const { makeScene } = fakeScene();
      const old = (hours: number) => ({
        ...sampleBody('push', NOW),
        source: { state: 'stale' as const, asOf: new Date(NOW - hours * 3_600_000).toISOString() },
      });
      const props = { reduced: true, compact: true, loadThree, makeScene };
      const { rerender } = render(<BodyHologram state={old(26)} {...props} />);
      expect(screen.getByTestId('body-source')).toHaveTextContent('STALE · 26 h · estimate');
      rerender(<BodyHologram state={old(72)} chosen="quads" {...props} />);
      expect(screen.getAllByTestId('body-source')).toHaveLength(1);
      expect(screen.getByTestId('body-source')).toHaveTextContent('STALE · 3 days · estimate');
      await waitFor(() => expect(makeScene).toHaveBeenCalled());
    });
  });
});
