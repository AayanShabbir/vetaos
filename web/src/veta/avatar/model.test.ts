import {
  approach,
  blinkCurve,
  heardLevel,
  mouthFor,
  nextBlink,
  nextSaccade,
  poseFor,
  streamsFor,
  swing,
  trafficFor,
} from './model';

describe('Veta avatar model', () => {
  it('sends one stream for each running call, in turn, to the modules that are read', () => {
    expect(streamsFor({ state: 'thinking', toolCalls: 3, modules: ['money', 'engine'] })).toEqual([3, 5, 3]);
  });

  it('does not invent a module for a call whose module is not known', () => {
    expect(streamsFor({ state: 'thinking', toolCalls: 2 })).toEqual([-1, -1]);
  });

  it('shows no stream without a call, outside thinking, or past the limit', () => {
    expect(streamsFor({ state: 'thinking', modules: ['life'] })).toEqual([]);
    expect(streamsFor({ state: 'idle', toolCalls: 4, modules: ['life'] })).toEqual([]);
    expect(streamsFor({ state: 'thinking', toolCalls: 500 })).toHaveLength(12);
  });

  it('opens the mouth only while she speaks, and lets visemes win over the level', () => {
    expect(mouthFor({ state: 'listening', level: 1 }).open).toBe(0);
    expect(mouthFor({ state: 'speaking', level: 1 }).open).toBeGreaterThan(0.6);
    expect(mouthFor({ state: 'speaking', level: 1, visemes: { open: 0.1, wide: 2, round: Number.NaN } })).toEqual({
      open: 0.1,
      wide: 1,
      round: 0,
    });
  });

  it('gives the ring only what is heard', () => {
    expect(heardLevel({ state: 'listening', level: 0.4 })).toBe(0.4);
    expect(heardLevel({ state: 'speaking', level: 0.4 })).toBe(0);
    expect(heardLevel({ state: 'listening' })).toBe(0);
  });

  it('moves data effects only when data moves', () => {
    expect(trafficFor({ state: 'idle', level: 1, toolCalls: 5 })).toBe(0);
    expect(trafficFor({ state: 'offline', level: 1, toolCalls: 5 })).toBe(0);
    expect(trafficFor({ state: 'thinking', toolCalls: 2 })).toBe(0.5);
  });

  it('keeps red for alert', () => {
    for (const state of ['offline', 'idle', 'listening', 'thinking', 'speaking'] as const) {
      expect(poseFor(state).alert).toBe(0);
    }
    expect(poseFor('alert').alert).toBe(1);
  });

  it('is 95 % of the way after the blend time at any frame rate', () => {
    for (const fps of [30, 60, 120]) {
      let value = 0;
      for (let i = 0; i < fps * 0.45; i += 1) value = approach(value, 1, 1 / fps, 450);
      expect(value).toBeGreaterThan(0.94);
      expect(value).toBeLessThan(0.97);
    }
  });

  it('blinks fully, ends open, and at uneven times', () => {
    expect(blinkCurve(0.1)).toBe(1);
    expect(blinkCurve(0)).toBe(0);
    expect(blinkCurve(0.3)).toBeCloseTo(0);
    const values = [0.2, 0.9, 0.5];
    const waits = [0, 1, 2].map(() => nextBlink(() => values.push(values.shift()!) && values[0]!));
    expect(new Set(waits).size).toBeGreaterThan(1);
  });

  it('keeps the small eye jumps small, and never quite the same', () => {
    const values = [0, 0.3, 0.6, 0.99, 0.5];
    const jumps = values.map((_, i) => nextSaccade(() => values[(i += 1) % values.length]!));
    for (const jump of jumps) {
      expect(Math.hypot(jump.x, jump.y)).toBeLessThan(0.023);
      expect(jump.wait).toBeGreaterThanOrEqual(0.2);
    }
    expect(new Set(jumps.map((j) => j.x)).size).toBe(values.length);
  });

  it('lets the loose strand follow late, swing past and settle, also after a slow frame', () => {
    let strand = { at: 0, speed: 0 };
    const path = Array.from({ length: 480 }, () => (strand = swing(strand, 1, 1 / 60)).at);
    expect(path[5]).toBeLessThan(0.15);
    expect(Math.max(...path)).toBeGreaterThan(1.1);
    expect(path.at(-1)).toBeCloseTo(1, 1);
    expect(Math.abs(swing({ at: 0, speed: 0 }, 1, 0.5).at)).toBeLessThan(2);
  });
});
