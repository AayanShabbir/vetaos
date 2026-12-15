import fs from 'node:fs';
import path from 'node:path';
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLANET_SPECS, SKY_DOME_TEXTURE_URL, SUN_TEXTURE_URL } from '../solar/solarConfig';

const mountedRoots = vi.hoisted(() => [] as Array<{ unmount: () => void }>);

vi.mock('../../App', () => ({ App: () => null }));
vi.mock('react-dom/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-dom/client')>();
  return {
    ...actual,
    createRoot: (...args: Parameters<typeof actual.createRoot>) => {
      const root = actual.createRoot(...args);
      mountedRoots.push(root);
      return root;
    },
  };
});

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

afterEach(async () => {
  try {
    const roots = mountedRoots.splice(0);
    if (roots.length > 0) {
      await act(async () => {
        for (const root of roots) root.unmount();
      });
    }
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
    FakePaintObserver.instances = [];
    document.body.replaceChildren();
  }
});

function mountRoot(): void {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
}

const webRoot = process.cwd();
const html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');

function scriptTag(src: string): string {
  const escaped = src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(new RegExp(`<script\\b[^>]*src=["']${escaped}["'][^>]*>`));
  expect(match, `missing script tag for ${src}`).not.toBeNull();
  return match![0];
}

describe('startup shell', () => {
  it('does not block first paint on vendor chart and grid scripts', () => {
    for (const src of ['/vendor/uplot/uPlot.iife.min.js', '/vendor/gridstack/gridstack-all.js']) {
      expect(scriptTag(src), `${src} must be deferred`).toMatch(/\bdefer\b/);
    }
    expect(scriptTag('/src/main.tsx')).toContain('type="module"');
  });

  it('ships every vendor and planet asset referenced by the startup document', () => {
    for (const rel of [
      'public/vendor/uplot/uPlot.iife.min.js',
      'public/vendor/uplot/uPlot.min.css',
      'public/vendor/gridstack/gridstack-all.js',
      'public/vendor/gridstack/gridstack.min.css',
    ]) {
      expect(fs.existsSync(path.join(webRoot, rel)), rel).toBe(true);
    }
    const planetUrls = [SUN_TEXTURE_URL, SKY_DOME_TEXTURE_URL];
    for (const spec of PLANET_SPECS) {
      for (const key of [
        'textureUrl',
        'ringTextureUrl',
        'normalTextureUrl',
        'nightTextureUrl',
        'cloudsTextureUrl',
        'specularTextureUrl',
      ] as const) {
        const url = spec[key];
        if (url) planetUrls.push(url);
      }
    }
    for (const url of planetUrls) {
      expect(fs.existsSync(path.join(webRoot, 'public', url)), url).toBe(true);
    }
  });

  it('arms first paint only after the app mounts and resolves on a buffered paint entry', async () => {
    mountRoot();
    const raf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('PerformanceObserver', FakePaintObserver);

    await import('../../main');
    const { firstPaintReady } = await import('../solar/firstPaint');
    let settled = false;
    void firstPaintReady.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(raf).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(FakePaintObserver.instances).toHaveLength(1), { timeout: 500 });

    const observer = FakePaintObserver.instances[0]!;
    expect(observer.observed).toBe(true);
    expect(settled).toBe(false);

    observer.emit('first-contentful-paint');
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(true);
    expect(observer.disconnected).toBe(true);
  });

  it('falls back to two post-commit frames when paint timing is unavailable', async () => {
    mountRoot();
    const queue: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      queue.push(() => cb(0));
      return queue.length;
    });
    vi.stubGlobal('PerformanceObserver', undefined);

    await import('../../main');
    const { firstPaintReady } = await import('../solar/firstPaint');
    let settled = false;
    void firstPaintReady.then(() => {
      settled = true;
    });
    await vi.waitFor(() => expect(queue).toHaveLength(1), { timeout: 500 });
    await Promise.resolve();
    expect(settled).toBe(false);

    queue.shift()!();
    await Promise.resolve();
    expect(settled).toBe(false);
    expect(queue).toHaveLength(1);

    queue.shift()!();
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(true);
  });
});
