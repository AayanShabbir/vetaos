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
  const events = [
    'veta:harness-select',
    'veta:viewpoint-change',
    'veta:globe-zoom',
    'veta:motion-change',
    'veta:globe-spin-change',
    'veta:globe-arcs-change',
    'veta:globe-labels-change',
    'veta:tab-change',
  ];
  const group: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const event of events) group[event] = vi.fn();
  return {
    gate,
    resolveGate,
    events,
    group,
    before: vi.fn(),
    after: vi.fn(),
    unrelated: vi.fn(),
    factoryCalls: 0,
  };
});

vi.mock('/js/earth.js', async () => {
  shared.factoryCalls += 1;
  await shared.gate;
  window.addEventListener('veta:tab-change', shared.before);
  for (const event of shared.events) {
    window.addEventListener(event, shared.group[event] as EventListener);
  }
  window.addEventListener('veta:tab-change', shared.after);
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

  it('detaches a rejected injected loader synchronous listener before unmount', async () => {
    const rejected = vi.fn();
    const { unmount } = mount(() => {
      window.addEventListener('veta:rejected-now', rejected);
      return Promise.reject(new Error('rejected-now'));
    });
    await flush();
    fire('veta:rejected-now');
    expect(rejected).not.toHaveBeenCalled();
    unmount();
  });

  it('detaches a rejected injected loader listener after unmount', async () => {
    const rejected = vi.fn();
    const d = deferred();
    const { unmount } = mount(() => {
      window.addEventListener('veta:rejected-later', rejected);
      return d.p;
    });
    await flush();
    unmount();
    d.reject(new Error('rejected-later'));
    await flush();
    fire('veta:rejected-later');
    expect(rejected).not.toHaveBeenCalled();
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

  it('owns only the complete Earth bootstrap group across overlap, collisions, unmount and remount', async () => {
    const rejected = vi.fn();
    const first = mount();
    await flush();
    const rejectedRender = mount(() => {
      window.addEventListener('veta:rejected-custom', rejected);
      return Promise.reject(new Error('rejected-custom'));
    });
    await flush();
    fire('veta:rejected-custom');
    rejectedRender.unmount();
    expect(shared.factoryCalls).toBe(1);
    first.unmount();
    const second = mount();
    await flush();
    const customA: Record<string, ReturnType<typeof vi.fn>> = {};
    const customB: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const event of shared.events) {
      customA[event] = vi.fn();
      customB[event] = vi.fn();
    }
    const renderCustom = (fns: Record<string, ReturnType<typeof vi.fn>>) =>
      mount(() => {
        for (const event of shared.events) {
          window.addEventListener(event, fns[event] as EventListener);
        }
        return Promise.resolve();
      });
    const a = renderCustom(customA);
    const b = renderCustom(customB);
    await flush();
    shared.resolveGate();
    await flush();
    fire('veta:globe-zoom');
    fire('veta:tab-change');
    fire('veta:unrelated');
    expect(shared.group['veta:globe-zoom']).toHaveBeenCalledTimes(1);
    expect(shared.group['veta:tab-change']).toHaveBeenCalledTimes(1);
    expect(shared.before).toHaveBeenCalledTimes(1);
    expect(shared.after).toHaveBeenCalledTimes(1);
    expect(shared.unrelated).toHaveBeenCalledTimes(1);
    expect(customA['veta:globe-zoom']).toHaveBeenCalledTimes(1);
    expect(customA['veta:tab-change']).toHaveBeenCalledTimes(1);
    expect(customB['veta:globe-zoom']).toHaveBeenCalledTimes(1);
    expect(customB['veta:tab-change']).toHaveBeenCalledTimes(1);
    a.unmount();
    fire('veta:globe-zoom');
    expect(shared.group['veta:globe-zoom']).toHaveBeenCalledTimes(2);
    expect(customA['veta:globe-zoom']).toHaveBeenCalledTimes(1);
    expect(customB['veta:globe-zoom']).toHaveBeenCalledTimes(2);
    second.unmount();
    fire('veta:globe-zoom');
    fire('veta:tab-change');
    fire('veta:unrelated');
    expect(shared.group['veta:globe-zoom']).toHaveBeenCalledTimes(2);
    expect(shared.group['veta:tab-change']).toHaveBeenCalledTimes(1);
    expect(shared.before).toHaveBeenCalledTimes(2);
    expect(shared.after).toHaveBeenCalledTimes(2);
    expect(shared.unrelated).toHaveBeenCalledTimes(2);
    expect(customB['veta:globe-zoom']).toHaveBeenCalledTimes(3);
    expect(customB['veta:tab-change']).toHaveBeenCalledTimes(2);
    b.unmount();
    fire('veta:globe-zoom');
    fire('veta:tab-change');
    expect(customB['veta:globe-zoom']).toHaveBeenCalledTimes(3);
    expect(customB['veta:tab-change']).toHaveBeenCalledTimes(2);
    const third = mount();
    await flush();
    fire('veta:globe-zoom');
    fire('veta:tab-change');
    expect(shared.group['veta:globe-zoom']).toHaveBeenCalledTimes(3);
    expect(shared.group['veta:tab-change']).toHaveBeenCalledTimes(2);
    expect(shared.before).toHaveBeenCalledTimes(4);
    expect(shared.after).toHaveBeenCalledTimes(4);
    third.unmount();
    fire('veta:globe-zoom');
    expect(shared.group['veta:globe-zoom']).toHaveBeenCalledTimes(3);
    expect(rejected).not.toHaveBeenCalled();
    window.removeEventListener('veta:tab-change', shared.before);
    window.removeEventListener('veta:tab-change', shared.after);
    window.removeEventListener('veta:unrelated', shared.unrelated);
  });
});
