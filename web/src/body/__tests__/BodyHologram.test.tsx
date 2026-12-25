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
    expect(screen.getByText(/Hamstrings injured/)).toBeVisible();
    expect(screen.getByText(/Hamstrings injured/)).toHaveTextContent('on the far side');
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
});
