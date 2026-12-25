import { useEffect, useMemo, useReducer } from 'react';
import { registerActions, type NamedAction } from '../../../../actions/namedActions';
import { useStill } from '../../../../components/deck/hooks';
import type { Run } from './runModel';

export const SPEEDS = [1, 5, 15, 30, 60] as const;

interface State {
  /** The run this moment belongs to. A moment never moves over to another run. */
  key: string;
  /** Null is the latest moment. */
  at: number | null;
  playing: boolean;
  speed: number;
}

type Move =
  | { type: 'seek'; at: number }
  | { type: 'nudge'; by: number }
  | { type: 'event'; way: 1 | -1 }
  | { type: 'play' }
  | { type: 'latest' }
  | { type: 'speed'; speed: number }
  | { type: 'tick'; seconds: number };

export interface RunClock {
  /** Seconds of the day, or null at the latest moment. */
  at: number | null;
  /** The same moment as a number, for drawing. */
  now: number;
  past: boolean;
  playing: boolean;
  speed: number;
  move: (move: Move) => void;
  actions: {
    play: NamedAction;
    latest: NamedAction;
    previous: NamedAction;
    next: NamedAction;
    seek: NamedAction;
    speed: NamedAction;
  };
}

/** "09:44:10", "09:44" or plain seconds of the day. */
export function parseMoment(text: string): number | null {
  const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text.trim());
  if (clock) return Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3] ?? 0);
  return /^\d+(\.\d+)?$/.test(text.trim()) ? Number(text) : null;
}

const STEP_MS = 1000;

/** The one moment that the graph, the timeline and the log all show. */
export function useRunClock(run: Run, key: string): RunClock {
  const still = useStill();
  const times = useMemo(
    () => [
      ...new Set(
        run.events.flatMap((event) => (event.late || event.at === null ? [] : [event.at])),
      ),
    ],
    [run],
  );

  const place = (at: number): number | null => (at >= run.end ? null : Math.max(run.start, at));
  const reduce = (old: State, move: Move): State => {
    const state = old.key === key ? old : { ...old, key, at: null, playing: false };
    const now = state.at ?? run.end;
    switch (move.type) {
      case 'seek':
        return { ...state, at: place(move.at), playing: false };
      case 'nudge':
        return { ...state, at: place(now + move.by), playing: false };
      case 'event': {
        const to =
          move.way > 0
            ? times.find((time) => time > now)
            : times.filter((time) => time < now).at(-1);
        return { ...state, at: to === undefined ? state.at : place(to), playing: false };
      }
      case 'play':
        if (state.playing) return { ...state, playing: false };
        return { ...state, at: state.at ?? run.start, playing: true };
      case 'latest':
        return { ...state, at: null, playing: false };
      case 'speed':
        return { ...state, speed: move.speed };
      case 'tick': {
        if (!state.playing) return state;
        const at = place(now + move.seconds * state.speed);
        return { ...state, at, playing: at !== null };
      }
    }
  };
  const [state, move] = useReducer(reduce, { key, at: null, playing: false, speed: 60 });
  const mine = state.key === key && run.hasTime;
  const at = mine ? state.at : null;
  const playing = mine && state.playing;
  const { speed } = state;

  useEffect(() => {
    if (!playing) return;
    // Reduced motion: the picture stands still and is drawn again once a second.
    if (still) {
      const id = window.setInterval(() => move({ type: 'tick', seconds: STEP_MS / 1000 }), STEP_MS);
      return () => window.clearInterval(id);
    }
    let frame = 0;
    let last: number | null = null;
    const step = (time: number) => {
      // A hidden tab stops the frames. The time it was away does not count.
      if (last !== null) move({ type: 'tick', seconds: Math.min(0.25, (time - last) / 1000) });
      last = time;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, still]);

  const past = at !== null;
  const { hasTime } = run;
  const actions = useMemo<RunClock['actions']>(() => {
    const timed = () => (hasTime ? null : 'This run has no recorded times');
    return {
      play: {
        name: 'pipelines.play',
        label: () => 'Play the run, or pause it',
        blocked: timed,
        run: () => move({ type: 'play' }),
      },
      latest: {
        name: 'pipelines.latest',
        label: () => 'Return to the latest moment',
        blocked: () => timed() ?? (past ? null : 'This is the latest moment'),
        run: () => move({ type: 'latest' }),
      },
      previous: {
        name: 'pipelines.previousEvent',
        label: () => 'Go to the event before this moment',
        blocked: timed,
        run: () => move({ type: 'event', way: -1 }),
      },
      next: {
        name: 'pipelines.nextEvent',
        label: () => 'Go to the event after this moment',
        blocked: () => timed() ?? (past ? null : 'This is the latest moment'),
        run: () => move({ type: 'event', way: 1 }),
      },
      seek: {
        name: 'pipelines.seek',
        label: (moment) => `Show the run at ${moment}`,
        blocked: (moment) =>
          timed() ??
          (parseMoment(moment) === null ? 'Say the moment as a clock, like 09:44:10' : null),
        run: (moment) => move({ type: 'seek', at: parseMoment(moment)! }),
      },
      speed: {
        name: 'pipelines.speed',
        label: (speedText) => `Play at ${speedText} times real speed`,
        blocked: (speedText) =>
          SPEEDS.some((item) => item === Number(speedText))
            ? null
            : `Speeds are ${SPEEDS.join(', ')}`,
        run: (speedText) => move({ type: 'speed', speed: Number(speedText) }),
      },
    };
  }, [hasTime, past]);

  useEffect(() => registerActions(Object.values(actions)), [actions]);

  return { at, now: at ?? run.end, past, playing, speed, move, actions };
}
