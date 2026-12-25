import { useSyncExternalStore } from 'react';
import { createLimiter, VOICES, type SoundName } from './voices';

/* One audio context for the app. It is made at the first key or click and never before. */

const MUTED_KEY = 'vetaos.sound.muted';
const VOLUME_KEY = 'vetaos.sound.volume';
const DEFAULT_VOLUME = 0.7;
const REPEAT_MS = 60;
/** A sound that could not start within this time is dropped: late feedback is wrong feedback. */
const LATE_MS = 120;

export interface SoundState {
  muted: boolean;
  /** 0 to 1. At 1 the loudest possible peak is -18 dBFS. */
  volume: number;
  /** False until the first key or click. */
  awake: boolean;
}

let state: SoundState = { ...readSettings(), awake: false };
let ctx: AudioContext | null = null;
let limiter: AudioNode | null = null;
let level: GainNode | null = null;
const lastPlayed = new Map<SoundName, number>();
const listeners = new Set<() => void>();

function readSettings(): Pick<SoundState, 'muted' | 'volume'> {
  try {
    const stored = window.localStorage.getItem(VOLUME_KEY);
    const volume = stored === null || stored === '' ? NaN : Number(stored);
    return {
      muted: window.localStorage.getItem(MUTED_KEY) === 'true',
      volume: volume >= 0 && volume <= 1 ? volume : DEFAULT_VOLUME,
    };
  } catch {
    return { muted: false, volume: DEFAULT_VOLUME };
  }
}

function update(change: Partial<SoundState>): void {
  state = { ...state, ...change };
  // Short glide, so that mute stops a sound without a click.
  if (ctx && level) level.gain.setTargetAtTime(state.muted ? 0 : state.volume, ctx.currentTime, 0.008);
  for (const listener of listeners) listener();
}

function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Kept for this page only.
  }
}

function wake(): void {
  if (!ctx) {
    if (typeof AudioContext !== 'function') return;
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return; // No audio device: the app stays silent and works.
    }
    limiter = createLimiter(ctx);
    level = ctx.createGain();
    level.gain.value = state.muted ? 0 : state.volume;
    limiter.connect(level).connect(ctx.destination);
    update({ awake: true });
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
}

const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;

/** Call once when the app mounts. Waits for the first key or click; returns the clean-up. */
export function armSound(): () => void {
  // Stays on: a browser may put the context to sleep again, and some keys do not count as a gesture.
  for (const name of GESTURES) window.addEventListener(name, wake, true);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MUTED_KEY || event.key === VOLUME_KEY) update(readSettings());
  };
  window.addEventListener('storage', onStorage);
  return () => {
    for (const name of GESTURES) window.removeEventListener(name, wake, true);
    window.removeEventListener('storage', onStorage);
  };
}

/** Plays a sound and says whether it was accepted. Always show a mark or a word for the same event. */
export function play(name: SoundName): boolean {
  if (state.muted || state.volume === 0) return false;
  // The first key can ask for a sound before the listener of armSound() has seen that same key.
  if (!ctx && navigator.userActivation?.hasBeenActive) wake();
  if (!ctx || !limiter) return false;
  const asked = performance.now();
  if (asked - (lastPlayed.get(name) ?? -Infinity) < REPEAT_MS) return false;
  lastPlayed.set(name, asked);
  const desk = { ctx, out: limiter };
  const start = () => VOICES[name].play({ ...desk, at: desk.ctx.currentTime + 0.005 });
  if (ctx.state === 'running') {
    start();
  } else {
    void ctx
      .resume()
      .then(() => {
        if (performance.now() - asked < LATE_MS) start();
      })
      .catch(() => {});
  }
  return true;
}

export function setMuted(muted: boolean): void {
  store(MUTED_KEY, String(muted));
  update({ muted });
}

/** For the `m` key. Returns true when sound is now off. */
export function toggleMute(): boolean {
  setMuted(!state.muted);
  return state.muted;
}

export function setVolume(volume: number): void {
  const next = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : state.volume;
  store(VOLUME_KEY, String(next));
  update({ volume: next });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const readSound = (): SoundState => state;
export const useSound = (): SoundState => useSyncExternalStore(subscribe, readSound);
