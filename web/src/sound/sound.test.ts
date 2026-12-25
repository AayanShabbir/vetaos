import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CEILING, limiterCurve } from './voices';

/** Any audio node: every method returns a node, every parameter takes automation. */
const node = (): unknown =>
  new Proxy({} as Record<string | symbol, unknown>, {
    get: (own, key) => {
      if (key in own) return own[key];
      if (key === 'connect') return (next: unknown) => next;
      if (key === 'getChannelData') return () => new Float32Array(8);
      if (['gain', 'frequency', 'Q'].includes(String(key))) return (own[key] = node());
      return () => undefined;
    },
  });

let contexts: FakeContext[] = [];
class FakeContext {
  state = 'suspended';
  currentTime = 0;
  sampleRate = 8;
  destination = node();
  started = 0;
  constructor() {
    contexts.push(this);
  }
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  createGain = node;
  createBiquadFilter = node;
  createWaveShaper = node;
  createBuffer = node;
  createBufferSource = () => this.source();
  createOscillator = () => this.source();
  source() {
    const source = node() as { start: () => void };
    source.start = () => (this.started += 1);
    return source;
  }
}

let clock = 1000;
let disarm = () => {};
async function load() {
  vi.resetModules();
  const sound = await import('./sound');
  disarm = sound.armSound();
  return sound;
}
const press = async () => {
  window.dispatchEvent(new Event('keydown'));
  await Promise.resolve();
};

beforeEach(() => {
  contexts = [];
  clock = 1000;
  localStorage.clear();
  vi.stubGlobal('AudioContext', FakeContext);
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterEach(() => {
  disarm();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('sound', () => {
  it('makes no context and no sound before the first key or click, then one context', async () => {
    const { play, readSound } = await load();
    expect(play('tick')).toBe(false);
    expect(contexts).toHaveLength(0);
    await press();
    await press();
    expect(contexts).toHaveLength(1);
    expect(readSound().awake).toBe(true);
    expect(play('tick')).toBe(true);
    expect(contexts[0]!.started).toBeGreaterThan(0);
  });

  it('plays for the very key that wakes it, whichever listener runs first', async () => {
    const { play } = await load();
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false } });
    expect(play('powerUp')).toBe(false);
    vi.stubGlobal('navigator', { userActivation: { hasBeenActive: true } });
    expect(play('powerUp')).toBe(true);
    await press();
    expect(contexts).toHaveLength(1);
    expect(contexts[0]!.started).toBeGreaterThan(0);
  });

  it('never plays the same sound twice within 60 ms, and lets another one through', async () => {
    const { play } = await load();
    await press();
    expect(play('tick')).toBe(true);
    clock += 59;
    expect(play('tick')).toBe(false);
    expect(play('confirm')).toBe(true);
    clock += 1;
    expect(play('tick')).toBe(true);
  });

  it('drops a sound that the browser holds back too long', async () => {
    const { play } = await load();
    await press();
    const ctx = contexts[0]!;
    let release = () => {};
    ctx.state = 'suspended';
    ctx.resume = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    play('done');
    clock += 500;
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.started).toBe(0);
  });

  it('keeps mute and volume in local storage', async () => {
    const first = await load();
    await press();
    expect(first.toggleMute()).toBe(true);
    expect(first.play('alert')).toBe(false);
    first.setVolume(4);
    expect(first.readSound().volume).toBe(1);
    first.setVolume(Number.NaN);
    first.setVolume(0.25);
    disarm();
    const second = await load();
    expect(second.readSound()).toMatchObject({ muted: true, volume: 0.25, awake: false });
    expect(second.toggleMute()).toBe(false);
  });

  it('stays silent and does not fail without audio in the browser', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const { play } = await load();
    await press();
    expect(play('tick')).toBe(false);
  });
});

it('has a limiter that no input can push above -18 dBFS', () => {
  const curve = limiterCurve();
  const peak = Math.max(...curve.map(Math.abs));
  expect(peak).toBeLessThanOrEqual(CEILING);
  expect(20 * Math.log10(CEILING)).toBeCloseTo(-18);
  expect(curve[(curve.length - 1) / 2]).toBeCloseTo(0);
});
