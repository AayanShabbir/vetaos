import { useEffect, useMemo, useReducer } from 'react';
import { registerActions, type NamedAction } from '../../../../actions/namedActions';
import { useStill } from '../../../../components/deck/hooks';
import { parseClock } from '../parts/runTimelineModel';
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

const DAY = 86_400;

/** "09:44:10", "09:44" or plain seconds of the day. Null when there is no such moment in a day. */
export function parseMoment(text: string): number | null {
  const moment = text.trim();
  if (/^\d+(\.\d+)?$/.test(moment)) return Number(moment) < DAY ? Number(moment) : null;
  return parseClock(/^\d{1,2}:\d{2}$/.test(moment) ? `${moment}:00` : moment);
}

/** Reduced motion: the picture stands still and is drawn again once a second. */
const STILL_MS = 1000;
/** Nothing on the screen shows less than a second of the run, so a step is never shorter than that. */
const stepMs = (speed: number) => Math.max(50, 1000 / speed);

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
  // Another run starts at its latest moment, and so does this one when it comes back.
  if (state.key !== key) move({ type: 'latest' });
  const mine = state.key === key && run.hasTime;
  const at = mine ? state.at : null;
  const playing = mine && state.playing;
  const { speed } = state;

  useEffect(() => {
    if (!playing) return;
    const every = still ? STILL_MS : stepMs(speed);
    let timer: number | undefined;
    const watch = () => {
      window.clearInterval(timer);
      timer = undefined;
      // Nobody sees a hidden tab, so its run waits. The time it was away does not count.
      if (document.hidden) return;
      let last = performance.now();
      timer = window.setInterval(() => {
        const now = performance.now();
        move({ type: 'tick', seconds: Math.min(2 * every, now - last) / 1000 });
        last = now;
      }, every);
    };
    watch();
    document.addEventListener('visibilitychange', watch);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', watch);
    };
  }, [playing, still, speed]);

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
