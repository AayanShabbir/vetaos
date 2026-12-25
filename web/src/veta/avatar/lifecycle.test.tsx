import { act, render, screen, waitFor } from '@testing-library/react';
import { VetaAvatar } from './VetaAvatar';
import type { VetaBits } from './bits';
import { createVetaScene, type VetaScene } from './scene';

vi.mock('./scene', () => ({ createVetaScene: vi.fn() }));

/** A canvas context that only knows whether it was let go. */
function fakeContext(extensions: readonly string[]) {
  const loseContext = vi.fn();
  return {
    loseContext,
    isContextLost: () => false,
    getExtension: (name: string) =>
      name === 'WEBGL_lose_context' ? { loseContext } : extensions.includes(name) ? {} : null,
  };
}
type Fake = ReturnType<typeof fakeContext>;

const FLOATS = ['EXT_color_buffer_float'];
let contexts: Map<HTMLCanvasElement, Fake>;
let scenes: { [K in keyof VetaScene]: ReturnType<typeof vi.fn> }[];

function browser(extensions: readonly string[]) {
  contexts = new Map();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, fakeContext(extensions));
    return contexts.get(this) as unknown as RenderingContext;
  } as typeof HTMLCanvasElement.prototype.getContext);
}

const shape = {} as VetaBits;
const loaders = { loadThree: () => Promise.resolve({}), loadShape: () => Promise.resolve(shape) };
const avatar = (props = {}) => <VetaAvatar state="idle" {...loaders} {...props} />;
const canvasOf = (box: HTMLElement) => box.querySelector('canvas')!;

beforeEach(() => {
  scenes = [];
  vi.mocked(createVetaScene).mockImplementation((_three, canvas, options) => {
    // Like the real one: it takes the context of the canvas it draws on.
    canvas.getContext('webgl2');
    const scene = {
      update: vi.fn(),
      setReducedMotion: vi.fn(),
      resize: vi.fn(() => options.onFrame?.()),
      pause: vi.fn(),
      resume: vi.fn(),
      dispose: vi.fn(),
      stats: vi.fn(() => null),
    };
    scenes.push(scene);
    return scene;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('VetaAvatar with WebGL2', () => {
  it('draws, gives the test context back, and frees the scene on unmount', async () => {
    browser(FLOATS);
    const { container, unmount } = render(avatar());
    await waitFor(() => expect(screen.getByTestId('veta-avatar')).toHaveAttribute('data-phase', 'ready'));
    const probes = [...contexts].filter(([canvas]) => canvas !== canvasOf(container));
    expect(probes).toHaveLength(1);
    expect(probes[0]![1].loseContext).toHaveBeenCalledTimes(1);
    unmount();
    expect(scenes).toHaveLength(1);
    expect(scenes[0]!.dispose).toHaveBeenCalledTimes(1);
  });

  it('gives the test context back when the machine cannot draw into floats', () => {
    browser([]);
    render(avatar());
    expect(screen.getByText(/3D is off here/)).toBeInTheDocument();
    expect(contexts.size).toBe(1);
    expect([...contexts.values()][0]!.loseContext).toHaveBeenCalledTimes(1);
    expect(createVetaScene).not.toHaveBeenCalled();
  });

  it('frees the scene when the context is lost, and starts again on a new canvas when it is back', async () => {
    browser(FLOATS);
    const { container } = render(avatar());
    await waitFor(() => expect(scenes).toHaveLength(1));
    const first = canvasOf(container);
    const lost = new Event('webglcontextlost', { cancelable: true });
    act(() => void first.dispatchEvent(lost));
    expect(lost.defaultPrevented).toBe(true);
    expect(scenes[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/3D is off here/)).toBeInTheDocument();

    act(() => void first.dispatchEvent(new Event('webglcontextrestored')));
    await waitFor(() => expect(scenes).toHaveLength(2));
    expect(canvasOf(container)).not.toBe(first);
    // The context that came back on the old canvas would stay alive for nobody.
    expect(contexts.get(first)!.loseContext).toHaveBeenCalledTimes(1);
    expect(contexts.get(canvasOf(container))!.loseContext).not.toHaveBeenCalled();
  });

  it('lets a context go that comes back after she is gone', async () => {
    browser(FLOATS);
    const { container, unmount } = render(avatar());
    await waitFor(() => expect(scenes).toHaveLength(1));
    const canvas = canvasOf(container);
    act(() => void canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
    unmount();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(contexts.get(canvas)!.loseContext).toHaveBeenCalledTimes(1);
    expect(scenes).toHaveLength(1);
  });

  it('does not build a scene for a component that left while the files were loading', async () => {
    browser(FLOATS);
    let arrive: (bits: VetaBits) => void = () => {};
    const { unmount } = render(avatar({ loadShape: () => new Promise<VetaBits>((done) => (arrive = done)) }));
    unmount();
    await act(async () => arrive(shape));
    expect(createVetaScene).not.toHaveBeenCalled();
  });

  it('stands still when the system asks for it, whatever the caller says, and also when that changes later', async () => {
    browser(FLOATS);
    let change = () => {};
    const query = { matches: true, addEventListener: (_: string, next: () => void) => (change = next), removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', () => query);
    const { rerender } = render(avatar({ reducedMotion: false }));
    await waitFor(() => expect(scenes).toHaveLength(1));
    const last = () => scenes[0]!.setReducedMotion.mock.lastCall![0] as boolean;
    expect(last()).toBe(true);
    act(() => {
      query.matches = false;
      change();
    });
    expect(last()).toBe(false);
    rerender(avatar({ reducedMotion: true }));
    expect(last()).toBe(true);
    rerender(avatar({ reducedMotion: false }));
    act(() => {
      query.matches = true;
      change();
    });
    expect(last()).toBe(true);
  });

  it('drops a restored context before anything else, also when no scene was made on it', async () => {
    browser(FLOATS);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(createVetaScene).mockImplementationOnce((_three, canvas) => {
      canvas.getContext('webgl2');
      throw new Error('the driver gave up halfway');
    });
    const { container } = render(avatar());
    await waitFor(() => expect(screen.getByText(/3D is off here/)).toBeInTheDocument());
    const first = canvasOf(container);
    act(() => void first.dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
    act(() => void first.dispatchEvent(new Event('webglcontextrestored')));
    expect(contexts.get(first)!.loseContext).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(scenes).toHaveLength(1));
  });
});

describe('VetaAvatar in an old web view', () => {
  beforeEach(() => browser([]));

  it('works without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(() => render(avatar()).unmount()).not.toThrow();
  });

  it('works when the media query has no events', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(() => render(avatar()).unmount()).not.toThrow();
  });
});
