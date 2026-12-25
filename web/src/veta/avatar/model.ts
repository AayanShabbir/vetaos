import type { StationId } from '../../data/shell';

/* What each state means for her face, in numbers. No drawing here: this part is tested on its own. */

export type ModuleId = StationId;
export type VetaState = 'offline' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'alert';

export interface Visemes {
  open: number;
  wide: number;
  round: number;
}

export interface VetaData {
  state: VetaState;
  /** Loudness of the voice that is heard or spoken, 0..1. */
  level?: number;
  visemes?: Visemes;
  /** Modules she reads right now. */
  modules?: readonly ModuleId[];
  /** Tool calls that run right now. */
  toolCalls?: number;
}

/** Clockwise around the ring, from the break at the upper left. */
export const MODULES: readonly { id: ModuleId; label: string }[] = [
  { id: 'life', label: 'Life' },
  { id: 'school', label: 'School' },
  { id: 'fitness', label: 'Fitness' },
  { id: 'money', label: 'Money' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'engine', label: 'Engine' },
  { id: 'settings', label: 'Settings' },
];

export const STATES: Record<VetaState, { word: string; says: string }> = {
  offline: { word: 'Offline', says: 'Not connected' },
  idle: { word: 'Idle', says: 'Ready when you are' },
  listening: { word: 'Listening', says: 'Hears you' },
  thinking: { word: 'Thinking', says: 'Works on it' },
  speaking: { word: 'Speaking', says: 'Answers' },
  alert: { word: 'Alert', says: 'Something needs you now' },
};

/** The ring is open between these two angles (degrees, counter-clockwise from the right). */
export const RING_GAP = [98, 142] as const;
/** Ticks sit 45 degrees apart; the eighth place is the break. */
export const TICK_DEG = [67.5, 22.5, -22.5, -67.5, -112.5, -157.5, -198] as const;

export const SHAPE_NAMES = ['blinkL', 'blinkR', 'browUp', 'browDown', 'jaw', 'wide', 'round', 'smileL', 'smileR'] as const;

/** Every number that can blend. The scene moves toward these; it never jumps unless motion is reduced. */
export interface Pose {
  blink: number;
  browUp: number;
  browDown: number;
  smile: number;
  /** Extra lift of one corner of the mouth, on the lit side. This is where her amusement sits. */
  smirk: number;
  /** Radians: turn, nod, lean to the side. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Toward the viewer. */
  near: number;
  open: number;
  hard: number;
  off: number;
  /** Radius of the aperture as a share of the iris. */
  aperture: number;
  eyes: number;
  listen: number;
  alert: number;
  power: number;
}

const REST: Pose = {
  // The lid rests on the iris. An iris that is seen whole is a stare.
  blink: 0.24,
  browUp: 0.2,
  browDown: 0,
  smile: 0.26,
  smirk: 0.5,
  yaw: -0.29,
  pitch: 0.02,
  roll: 0.045,
  near: 0,
  open: 0,
  hard: 0,
  off: 0,
  aperture: 0.42,
  eyes: 0.8,
  listen: 0,
  alert: 0,
  power: 1,
};

const POSES: Record<VetaState, Partial<Pose>> = {
  offline: { blink: 0.64, browUp: 0, smile: 0, smirk: 0, yaw: -0.22, pitch: 0.12, roll: 0, off: 1, eyes: 0, aperture: 0.46, power: 0.85 },
  idle: {},
  listening: { yaw: -0.17, pitch: 0.05, roll: 0.085, near: 0.42, browUp: 0.5, smile: 0.3, smirk: 0.4, blink: 0.12, aperture: 0.46, eyes: 1, listen: 1 },
  thinking: { yaw: -0.26, pitch: -0.03, browUp: 0, browDown: 0.2, smile: 0.1, smirk: 0.4, blink: 0.27, open: 1, aperture: 0.24, eyes: 1 },
  speaking: { yaw: -0.21, browUp: 0.22, smile: 0.2, smirk: 0.25, eyes: 0.95, blink: 0.15, near: 0.12 },
  alert: { yaw: -0.14, pitch: 0.05, roll: 0, near: 0.2, browUp: 0, browDown: 0.8, smile: 0, smirk: 0, blink: 0.16, hard: 1, alert: 1, eyes: 1, aperture: 0.32, power: 1.06 },
};

export const poseFor = (state: VetaState): Pose => ({ ...REST, ...POSES[state] });

const unit = (value: number | undefined) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value!)) : 0);

/** Mouth for one moment. Without visemes only the loudness is known, so only the jaw and a little width move. */
export function mouthFor(data: VetaData): Visemes {
  if (data.state !== 'speaking') return { open: 0, wide: 0, round: 0 };
  if (data.visemes) {
    return { open: unit(data.visemes.open), wide: unit(data.visemes.wide), round: unit(data.visemes.round) };
  }
  const level = unit(data.level);
  return { open: level ** 0.8 * 0.72, wide: level * 0.18, round: 0 };
}

/** Level that the ring may show: only the voice of the owner while she listens. */
export const heardLevel = (data: VetaData): number => (data.state === 'listening' ? unit(data.level) : 0);

export const MAX_STREAMS = 12;

/**
 * One stream for each running tool call, sent to the modules in turn. -1 is a stream whose module is not known;
 * it ends on the ring between two ticks and lights nothing.
 */
export function streamsFor(data: VetaData): number[] {
  if (data.state !== 'thinking') return [];
  const calls = Math.min(MAX_STREAMS, Math.max(0, Math.floor(data.toolCalls ?? 0)));
  const known = [...new Set(data.modules ?? [])].map((id) => MODULES.findIndex((m) => m.id === id)).filter((i) => i >= 0);
  return Array.from({ length: calls }, (_, i) => (known.length ? known[i % known.length]! : -1));
}

/** How much data moves, 0..1. Hair pulses and the falling columns run on this and stand still without it. */
export function trafficFor(data: VetaData): number {
  if (data.state === 'offline') return 0;
  const calls = data.state === 'thinking' ? unit((data.toolCalls ?? 0) / 4) : 0;
  const voice = data.state === 'speaking' || data.state === 'listening' ? unit(data.level) * 0.5 : 0;
  return Math.max(calls, voice);
}

/** Smooth approach that does not depend on the frame rate. 95 % of the way after `ms`. */
export const approach = (from: number, to: number, dt: number, ms: number) =>
  to + (from - to) * Math.exp((-3 * dt * 1000) / ms);

/** Uneven blinks, like a person: 2 to 6.5 s apart, one in six comes double. */
export function nextBlink(random: () => number): number {
  return random() < 0.16 ? 0.28 : 2 + 4.5 * random() ** 1.3;
}

/** Lid position during one blink, `t` in seconds: quick down, short hold, slower up. */
export function blinkCurve(t: number): number {
  if (t < 0 || t > 0.3) return 0;
  if (t < 0.08) return Math.sin((t / 0.08) * (Math.PI / 2));
  if (t < 0.12) return 1;
  return 0.5 + 0.5 * Math.cos(((t - 0.12) / 0.18) * Math.PI);
}

/** Small jumps of the eye while it rests on one point: 0.2 to 1.1 s apart, a fraction of a degree to about one. */
export function nextSaccade(random: () => number): { x: number; y: number; wait: number } {
  const size = 0.004 + 0.018 * random() ** 2;
  const angle = random() * Math.PI * 2;
  return { x: Math.cos(angle) * size, y: Math.sin(angle) * size * 0.6, wait: 0.2 + 0.9 * random() };
}

export interface Spring {
  at: number;
  speed: number;
}

/** A weight on a soft spring: follows late, swings past, settles. Small fixed steps keep it stable after a slow frame. */
export function swing(spring: Spring, to: number, dt: number): Spring {
  let { at, speed } = spring;
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let i = 0; i < steps; i += 1) {
    speed += ((to - at) * 11 - speed * 1.5) * h;
    at += speed * h;
  }
  return { at, speed };
}
