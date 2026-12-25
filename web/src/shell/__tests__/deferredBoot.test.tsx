import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type PaintCallback = (list: { getEntries: () => Array<{ name: string }> }) => void;

class FakePaintObserver {
  static supportedEntryTypes = ['paint'];
  static instances: FakePaintObserver[] = [];
  observed = false;
  disconnected = false;
  constructor(private readonly cb: PaintCallback) {
    FakePaintObserver.instances.push(this);
  }
  observe(): void {
    this.observed = true;
  }
  disconnect(): void {
    this.disconnected = true;
  }
  emit(name: string): void {
    this.cb({ getEntries: () => [{ name }] });
  }
}

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  FakePaintObserver.instances = [];
  setHidden(false);
  window.history.replaceState({}, '', '/');
  document.documentElement.removeAttribute('data-motion');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  setHidden(false);
  window.history.replaceState({}, '', '/');
});

describe('production boot and deferred SolarStage', () => {
  it('paints the Horizon shell first and mounts SolarStage WebGL only after first paint', async () => {
    vi.stubGlobal('PerformanceObserver', FakePaintObserver);
    const { App } = await import('../../App');
    const { armFirstPaint } = await import('../solar/firstPaint');
    const view = render(<App />);

    expect(document.getElementById('v4-viewport-shell')).not.toBeNull();
    expect(document.getElementById('panel-life')).toBeInTheDocument();
    expect(document.getElementById('veta-station-name')).toHaveTextContent('Life');
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    const still = document.getElementById('solar-fallback-still');
    expect(still).not.toBeNull();
    expect(still).not.toHaveAttribute('hidden');
    expect(still).toHaveAttribute('src', '/assets/planets/fallback-sun.webp');

    armFirstPaint();
    expect(FakePaintObserver.instances).toHaveLength(1);
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();

    FakePaintObserver.instances[0]!.emit('first-contentful-paint');
    await vi.waitFor(
      () => expect(document.getElementById('solar-webgl-canvas')).not.toBeNull(),
      { timeout: 1000 },
    );

    view.unmount();
    await Promise.resolve();
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
  });

  it('does not mount WebGL while hidden at first paint, then mounts once visible', async () => {
    setHidden(true);
    vi.stubGlobal('PerformanceObserver', FakePaintObserver);
    const { App } = await import('../../App');
    const { armFirstPaint } = await import('../solar/firstPaint');
    const view = render(<App />);

    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    armFirstPaint();
    FakePaintObserver.instances[0]!.emit('first-contentful-paint');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();

    act(() => {
      setHidden(false);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await vi.waitFor(
      () => expect(document.getElementById('solar-webgl-canvas')).not.toBeNull(),
      { timeout: 1000 },
    );
    view.unmount();
  });

  it('keeps the safe fallback when the deferred SolarStage module fails to load', async () => {
    vi.stubGlobal('PerformanceObserver', FakePaintObserver);
    const failingLoader = () => Promise.reject(new Error('solar chunk failed'));
    const { App } = await import('../../App');
    const { armFirstPaint } = await import('../solar/firstPaint');
    const view = render(<App loadSolarStage={failingLoader} />);

    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    armFirstPaint();
    FakePaintObserver.instances[0]!.emit('first-contentful-paint');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    const still = document.getElementById('solar-fallback-still');
    expect(still).not.toBeNull();
    expect(still).not.toHaveAttribute('hidden');
    expect(still).toHaveAttribute('src', '/assets/planets/fallback-sun.webp');
    view.unmount();
  });

  it('cancels a pending first-paint mount when unmounted before paint', async () => {
    vi.stubGlobal('PerformanceObserver', FakePaintObserver);
    const { App } = await import('../../App');
    const { armFirstPaint } = await import('../solar/firstPaint');
    const view = render(<App />);

    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    armFirstPaint();
    view.unmount();

    FakePaintObserver.instances[0]!.emit('first-contentful-paint');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
  });

  it('still defers WebGL under reduced motion and mounts the static stage after first paint', async () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    vi.stubGlobal('PerformanceObserver', FakePaintObserver);
    const { App } = await import('../../App');
    const { armFirstPaint } = await import('../solar/firstPaint');
    const view = render(<App />);

    expect(document.documentElement).toHaveAttribute('data-motion', 'reduced');
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    const still = document.getElementById('solar-fallback-still');
    expect(still).not.toBeNull();
    expect(still).not.toHaveAttribute('hidden');

    armFirstPaint();
    FakePaintObserver.instances[0]!.emit('first-contentful-paint');
    await vi.waitFor(
      () => expect(document.getElementById('solar-webgl-canvas')).not.toBeNull(),
      { timeout: 1000 },
    );
    view.unmount();
  });

  it('keeps /gallery out of the eager shell render and resolves it lazily on deep link', async () => {
    window.history.replaceState({}, '', '/gallery');
    const { App } = await import('../../App');
    const view = render(<App />);

    expect(screen.queryByTestId('route-gallery')).toBeNull();
    expect(document.getElementById('v4-viewport-shell')).toBeNull();

    const gallery = await screen.findByTestId('route-gallery');
    expect(gallery).toHaveTextContent('VetaOS components');
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    view.unmount();
  });

  it('preserves shell deep links and station navigation with no eager WebGL canvas', async () => {
    window.history.replaceState({}, '', '/school');
    const { App } = await import('../../App');
    const view = render(<App />);

    expect(document.getElementById('panel-school')).toBeInTheDocument();
    expect(document.documentElement.dataset.domain).toBe('school');
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    // No solar stage and no still picture is fetched for a station that does not show one.
    expect(document.getElementById('solar-stage')).toBeNull();
    expect(document.getElementById('solar-fallback-still')).toBeNull();

    fireEvent.click(document.querySelector('[data-testid="dock-life"]')!);
    expect(document.getElementById('panel-life')).toBeInTheDocument();
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(document.getElementById('solar-webgl-canvas')).toBeNull();
    view.unmount();
  });
});
