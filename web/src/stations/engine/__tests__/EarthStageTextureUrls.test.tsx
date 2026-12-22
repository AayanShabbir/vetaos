// Ruling "CI, Earth images on /engine addresses": earth.js asks for ./assets/earth/*, which is a 404 when the
// app opens on /engine/... EarthStage loads the vendored three module first and wraps
// TextureLoader.prototype.load once, so only ./assets/earth/ URLs become /assets/earth/. earth.js is not touched.
const probe = vi.hoisted(() => ({
  order: [] as string[],
  loadCalls: [] as unknown[],
  loadThis: [] as unknown[],
  protoSets: 0,
  failThree: false,
  earthRuns: 0,
  threeRuns: 0,
}));

function threeFactory() {
  probe.threeRuns += 1;
  probe.order.push('three');
  if (probe.failThree) throw new Error('vendored three unavailable');
  class TextureLoader {
    load(url: unknown, ...rest: unknown[]) {
      probe.loadCalls.push(url);
      probe.loadThis.push(this);
      return { url, rest };
    }
  }
  const original = TextureLoader.prototype.load;
  let current = original;
  Object.defineProperty(TextureLoader.prototype, 'load', {
    configurable: true,
    enumerable: false,
    get: () => current,
    set: (value) => {
      probe.protoSets += 1;
      current = value;
    },
  });
  return { TextureLoader };
}

function earthFactory() {
  probe.earthRuns += 1;
  probe.order.push('earth');
  return { default: {} };
}

async function fresh(address = '/engine/map') {
  window.history.pushState({}, '', address);
  vi.resetModules();
  vi.doMock('/vendor/three.module.min.js', threeFactory);
  vi.doMock('/js/earth.js', earthFactory);
  probe.order.length = 0;
  probe.loadCalls.length = 0;
  probe.loadThis.length = 0;
  probe.protoSets = 0;
  probe.failThree = false;
  probe.earthRuns = 0;
  probe.threeRuns = 0;
  const rtl = await import('@testing-library/react');
  const { MemoryRouter } = await import('react-router-dom');
  const { EarthStage } = await import('../../../shell/EarthStage');
  const { EngineProvider } = await import('../../../data/engineStore');
  const { StationProvider } = await import('../../../shell/useStation');
  const states: string[] = [];
  const mount = (loader?: () => Promise<unknown>) =>
    rtl.render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <EngineProvider>
          <StationProvider>
            <EarthStage loadEarthEngine={loader} onImportStateChange={(s) => states.push(s)} />
          </StationProvider>
        </EngineProvider>
      </MemoryRouter>,
    );
  const flush = () =>
    rtl.act(async () => {
      await new Promise((r) => setTimeout(r, 0));
      await vi.dynamicImportSettled();
    });
  return { mount, flush, states };
}

async function textureLoaderClass() {
  const specifier = '/vendor/three.module.min.js';
  const three = (await import(/* @vite-ignore */ specifier)) as {
    TextureLoader: new () => { load: (url: unknown, ...rest: unknown[]) => unknown };
  };
  return three.TextureLoader;
}

describe('EarthStage texture URL fix', () => {
  afterEach(async () => {
    await vi.dynamicImportSettled();
    window.history.pushState({}, '', '/');
  });

  it('loads the vendored library before earth.js and rewrites only ./assets/earth/ URLs', async () => {
    const { mount, flush } = await fresh();
    const view = mount();
    await flush();
    expect(probe.order).toEqual(['three', 'earth']);
    const TextureLoader = await textureLoaderClass();
    const loader = new TextureLoader();
    const onLoad = () => undefined;
    const result = loader.load('./assets/earth/earth_atmos_2048.jpg', onLoad);
    expect(probe.loadCalls).toEqual(['/assets/earth/earth_atmos_2048.jpg']);
    expect(probe.loadThis[0]).toBe(loader);
    expect(result).toEqual({ url: '/assets/earth/earth_atmos_2048.jpg', rest: [onLoad] });
    probe.loadCalls.length = 0;
    const untouched: unknown[] = [
      '/assets/earth/already.jpg',
      '/assets/planets/mars.webp',
      './assets/earthling/x.jpg',
      './assets/other/earth/x.jpg',
      'assets/earth/x.jpg',
      'file:///assets/earth/x.jpg',
      '',
      undefined,
      42,
    ];
    for (const url of untouched) loader.load(url);
    expect(probe.loadCalls).toEqual(untouched);
    view.unmount();
  });

  it('wraps once, also after unmount and remount, also when remounted before the import settled', async () => {
    const { mount, flush } = await fresh();
    const first = mount();
    first.unmount();
    const second = mount();
    await flush();
    second.unmount();
    const third = mount();
    await flush();
    third.unmount();
    expect(probe.earthRuns).toBe(1);
    expect(probe.threeRuns).toBe(1);
    expect(probe.protoSets).toBe(1);
    const TextureLoader = await textureLoaderClass();
    new TextureLoader().load('./assets/earth/a.jpg');
    expect(probe.loadCalls).toEqual(['/assets/earth/a.jpg']);
  });

  it('still imports earth.js on its present path when the library cannot be loaded', async () => {
    const { mount, flush, states } = await fresh();
    probe.failThree = true;
    const view = mount();
    await flush();
    expect(probe.order).toEqual(['three', 'earth']);
    expect(probe.earthRuns).toBe(1);
    expect(states).toContain('ready');
    expect(states).not.toContain('failed');
    expect(document.getElementById('earth-fallback')).toBeInTheDocument();
    view.unmount();
  });

  it('does not load the library when a test supplies loadEarthEngine', async () => {
    const { mount, flush } = await fresh();
    const loader = vi.fn(() => Promise.resolve());
    const view = mount(loader);
    await flush();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(probe.threeRuns).toBe(0);
    expect(probe.earthRuns).toBe(0);
    view.unmount();
  });

  it('leaves earth.js alone when ./assets/earth/ already resolves to /assets/earth/ at this address', async () => {
    // earth.js loads its textures while it is evaluated, so the document address at that moment decides.
    const { mount, flush } = await fresh('/');
    const view = mount();
    await flush();
    expect(probe.threeRuns).toBe(0);
    expect(probe.order).toEqual(['earth']);
    view.unmount();
  });
});
