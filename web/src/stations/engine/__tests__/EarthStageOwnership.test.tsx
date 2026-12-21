import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EarthStage } from '../../../shell/EarthStage';
import { EngineProvider } from '../../../data/engineStore';
import { StationProvider } from '../../../shell/useStation';

const ORIG = window.addEventListener;

const shared = vi.hoisted(() => {
  let resolveGate!: () => void;
  const gate = new Promise<void>((resolve) => {
    resolveGate = resolve;
  });
  return { gate, resolveGate, known: vi.fn(), unrelated: vi.fn() };
});

vi.mock('/js/earth.js', async () => {
  await shared.gate;
  window.addEventListener('veta:globe-zoom', shared.known);
  window.addEventListener('veta:unrelated', shared.unrelated);
  return { default: {} };
});

type Deferred = { p: Promise<void>; resolve: () => void; reject: (e: unknown) => void };
const pending: Deferred[] = [];
function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const p = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const d = { p, resolve, reject };
  pending.push(d);
  return d;
}
function mount(loader?: () => Promise<unknown>) {
  return render(
    <MemoryRouter initialEntries={['/engine/map']}>
      <EngineProvider>
        <StationProvider>
          <EarthStage loadEarthEngine={loader} />
        </StationProvider>
      </EngineProvider>
    </MemoryRouter>,
  );
}
async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}
function fire(type: string) {
  window.dispatchEvent(new CustomEvent(type));
}

afterEach(async () => {
  for (const d of pending.splice(0)) d.resolve();
  await flush();
});

describe('EarthStage listener ownership', () => {
  it('keeps an unrelated veta listener added while an injected loader is pending', async () => {
    const d = deferred();
    const unrelated = vi.fn();
    const { unmount } = mount(() => d.p);
    window.addEventListener('veta:unrelated-pending', unrelated);
    d.resolve();
    await flush();
    unmount();
    fire('veta:unrelated-pending');
    expect(unrelated).toHaveBeenCalledTimes(1);
    window.removeEventListener('veta:unrelated-pending', unrelated);
  });

  it('removes only the unmounted owner listener when overlapping injected loads settle earlier first', async () => {
    const a = deferred();
    const b = deferred();
    const fa = vi.fn();
    const fb = vi.fn();
    const first = mount(() => {
      window.addEventListener('veta:owner-a', fa);
      return a.p;
    });
    const second = mount(() => {
      window.addEventListener('veta:owner-b', fb);
      return b.p;
    });
    a.resolve();
    await flush();
    first.unmount();
    fire('veta:owner-a');
    expect(fa).not.toHaveBeenCalled();
    fire('veta:owner-b');
    expect(fb).toHaveBeenCalledTimes(1);
    expect(window.addEventListener).not.toBe(ORIG);
    b.resolve();
    await flush();
    expect(window.addEventListener).toBe(ORIG);
    second.unmount();
    fire('veta:owner-b');
    expect(fb).toHaveBeenCalledTimes(1);
  });

  it('detaches only the first injected owner listener after sequential loads', async () => {
    const fx = vi.fn();
    const fy = vi.fn();
    const first = mount(() => {
      window.addEventListener('veta:seq-x', fx);
      return Promise.resolve();
    });
    await flush();
    const second = mount(() => {
      window.addEventListener('veta:seq-y', fy);
      return Promise.resolve();
    });
    await flush();
    first.unmount();
    fire('veta:seq-x');
    expect(fx).not.toHaveBeenCalled();
    fire('veta:seq-y');
    expect(fy).toHaveBeenCalledTimes(1);
    second.unmount();
  });

  it('does not own an injected listener added after the loader awaits', async () => {
    const d = deferred();
    const sync = vi.fn();
    const asyncListener = vi.fn();
    const { unmount } = mount(async () => {
      window.addEventListener('veta:sync-load', sync);
      await d.p;
      window.addEventListener('veta:async-load', asyncListener);
    });
    await flush();
    d.resolve();
    await flush();
    unmount();
    fire('veta:sync-load');
    fire('veta:async-load');
    expect(sync).not.toHaveBeenCalled();
    expect(asyncListener).toHaveBeenCalledTimes(1);
    window.removeEventListener('veta:async-load', asyncListener);
  });

  it('preserves a foreign window.addEventListener wrapper installed while pending', async () => {
    const a = deferred();
    const { unmount } = mount(() => {
      window.addEventListener('veta:foreign', vi.fn());
      return a.p;
    });
    const ours = window.addEventListener;
    const foreign = function (
      this: Window,
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) {
      return ours.call(window, type, listener, options);
    } as typeof window.addEventListener;
    window.addEventListener = foreign;
    try {
      a.resolve();
      await flush();
      expect(window.addEventListener).toBe(foreign);
      unmount();
    } finally {
      window.addEventListener = ORIG;
    }
  });

  it('keeps shared module listeners for a live waiter when a pending owner unmounts', async () => {
    const first = mount();
    await flush();
    first.unmount();
    const second = mount();
    await flush();
    shared.resolveGate();
    await flush();
    fire('veta:globe-zoom');
    fire('veta:unrelated');
    expect(shared.known).toHaveBeenCalledTimes(1);
    expect(shared.unrelated).toHaveBeenCalledTimes(1);
    second.unmount();
    fire('veta:globe-zoom');
    fire('veta:unrelated');
    expect(shared.known).toHaveBeenCalledTimes(1);
    expect(shared.unrelated).toHaveBeenCalledTimes(2);
    window.removeEventListener('veta:globe-zoom', shared.known);
    window.removeEventListener('veta:unrelated', shared.unrelated);
  });
});
