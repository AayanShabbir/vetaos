import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EarthStage } from '../../../shell/EarthStage';
import { EngineProvider } from '../../../data/engineStore';
import { StationProvider } from '../../../shell/useStation';

const EVENTS = [
  'veta:harness-select',
  'veta:viewpoint-change',
  'veta:globe-zoom',
  'veta:motion-change',
  'veta:globe-spin-change',
  'veta:globe-arcs-change',
  'veta:globe-labels-change',
  'veta:tab-change',
] as const;

const shared = vi.hoisted(() => {
  let rejectGate!: (error: unknown) => void;
  const gate = new Promise<void>((_resolve, reject) => {
    rejectGate = reject;
  });
  return { gate, rejectGate, factoryCalls: 0 };
});

vi.mock('/js/earth.js', async () => {
  shared.factoryCalls += 1;
  await shared.gate;
  return { default: {} };
});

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
function fireAll() {
  for (const event of EVENTS) {
    window.dispatchEvent(new CustomEvent(event));
  }
}

describe('EarthStage mixed owner', () => {
  it('keeps a full custom bootstrap group when a pending default import rejects', async () => {
    const custom = EVENTS.map(() => vi.fn());
    const production = mount();
    await flush();
    expect(shared.factoryCalls).toBe(1);
    const injected = mount(() => {
      EVENTS.forEach((event, index) => {
        window.addEventListener(event, custom[index] as EventListener);
      });
      return Promise.resolve();
    });
    await flush();
    const baseline = custom.map((fn) => fn.mock.calls.length);
    fireAll();
    custom.forEach((fn, index) => {
      expect(fn).toHaveBeenCalledTimes((baseline[index] ?? 0) + 1);
    });
    await act(async () => {
      shared.rejectGate(new Error('default-rejected'));
      await Promise.resolve();
    });
    await flush();
    fireAll();
    custom.forEach((fn, index) => {
      expect(fn).toHaveBeenCalledTimes((baseline[index] ?? 0) + 2);
    });
    injected.unmount();
    fireAll();
    custom.forEach((fn, index) => {
      expect(fn).toHaveBeenCalledTimes((baseline[index] ?? 0) + 2);
    });
    production.unmount();
  });
});
