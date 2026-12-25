/**
 * The body of a log for a screen, without a wait on the first paint. The first numbers are those of the sample
 * that are in the build, of this page, or of the last visit; the module then gives the ones of now.
 */
import { useEffect, useMemo, useReducer, useState } from 'react';
import type { RegionId, Source } from '../body/bodyTypes';
import { toFitLog, toFitSet, toText } from './adapters';
import type { RustMaths } from './client';
import first from './firstAnswer.json';
import { FILES } from './glue/files';
import type { FitLog, FitOverview, FitSet } from './types';

/**
 * What to draw. All of it belongs together, also while the next answer is on its way: draw `log`, `at`, `region`
 * and `plan` from here and not from what was asked, and no number can stand beside the name of another.
 */
export interface BodyShown {
  log: FitLog;
  /** The moment of the numbers. */
  at: string;
  region: RegionId;
  plan: readonly FitSet[];
  /** The source that was given; stale when the numbers are old, unknown when there are none. */
  source: Source;
  /** Null while there is no answer. `source.reason` says why. */
  overview: FitOverview | null;
}

interface Kept {
  log: string;
  region: RegionId;
  plan: readonly FitSet[];
  planText: string;
  at: string;
  overview: FitOverview;
}

interface Asked {
  /** The name of the log. */
  text: string;
  log: FitLog;
  region: RegionId;
  plan: readonly FitSet[];
  planText: string;
}

const MOST = 12;
const OLD = 10 * 60_000;
const NO_PLAN: readonly FitSet[] = [];

/** A short name for a text and the module that reads it: a new module never shows the answers of an old one. */
export function nameOf(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
    b ^= b >>> 13;
  }
  return `${FILES.fit} ${text.length} ${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const isSame = (a: Pick<Kept, 'log' | 'region' | 'planText'>, b: Kept) =>
  a.log === b.log && a.region === b.region && a.planText === b.planText;

function readLast(store: string | null): Kept | null {
  if (!store) return null;
  try {
    const last = JSON.parse(window.localStorage.getItem(store) ?? 'null') as Kept | null;
    return last && typeof last.log === 'string' && last.overview ? last : null;
  } catch {
    return null;
  }
}

/** Null takes the saved numbers away. */
function saveLast(store: string | null, kept: Kept | null) {
  if (!store) return;
  try {
    if (kept) window.localStorage.setItem(store, JSON.stringify(kept));
    else window.localStorage.removeItem(store);
  } catch {
    // Then the next visit starts without numbers.
  }
}

/** Numbers that are not of now say their age. The sample stands still, and an unknown log has no numbers. */
function agedSource(source: Source, kept: Kept, at: string, failure: string | null): Source {
  if (source.state === 'sample' || source.state === 'unknown') return source;
  if (failure === null && Math.abs(Date.parse(at) - Date.parse(kept.at)) <= OLD) return source;
  return {
    state: 'stale',
    asOf: kept.at,
    reason: failure ?? 'These numbers are from the last visit.',
  };
}

export function makeUseBody(ask: RustMaths['bodyOverview']) {
  /** Oldest first. */
  let answers: Kept[] = [first as unknown as Kept];

  /** The answer to this question, or else one of the same log: its day and its weeks are right as well. */
  function find({ text, region, planText }: Asked, store: string | null): Kept | null {
    const own = answers.filter((kept) => kept.log === text);
    const known = own.find((kept) => isSame({ log: text, region, planText }, kept)) ?? own.at(-1);
    if (known) return known;
    const last = readLast(store);
    return last?.log === text ? last : null;
  }

  function keep(kept: Kept) {
    answers = [...answers.filter((old) => !isSame(old, kept)), kept].slice(-MOST);
  }

  /**
   * `source` says where the log is from. `region` is the one that is shown from close by. Keep the same `log`
   * and `plan` objects while nothing in them changes.
   *
   * `store` is the name in the browser store under which the answer is kept for the next visit. Without it nothing
   * is kept. A new name needs its words in stations/settings/storageMap.ts.
   */
  return function useBody(
    log: FitLog,
    at: string,
    source: Source,
    region: RegionId = 'quads',
    plan: readonly FitSet[] = NO_PLAN,
    store: string | null = null,
  ): BodyShown {
    const text = useMemo(() => nameOf(toText(toFitLog(log))), [log]);
    const planText = useMemo(() => toText(plan.map(toFitSet)), [plan]);
    const asked = useMemo<Asked>(
      () => ({ text, log, region, plan, planText }),
      [text, log, region, plan, planText],
    );
    /** The sample is in the build, and an empty log has nothing to keep. */
    const isOwn = source.state !== 'sample' && log.sets.length > 0;
    /** Goes up with each answer, which is a reason to look again. */
    const [answered, countAnswer] = useReducer((count: number) => count + 1, 0);
    const [failed, setFailed] = useState<{ text: string; reason: string } | null>(null);

    // The saved numbers go with the sets they are made of.
    useEffect(() => {
      if (!isOwn) saveLast(store, null);
    }, [isOwn, store]);

    useEffect(() => {
      const known = find(asked, store);
      if (known?.at === at && isSame({ ...asked, log: asked.text }, known)) return;
      let here = true;
      void ask(asked.log, at, asked.region, asked.plan).then((answer) => {
        const { text: name, planText: planName } = asked;
        if (answer.state === 'ok') {
          const { region: part, plan: sets } = asked;
          const kept: Kept = {
            log: name,
            region: part,
            plan: sets,
            planText: planName,
            at,
            overview: answer.value,
          };
          keep(kept);
          // A plan does not outlive the visit, and an answer that comes after the page went on is not saved.
          if (here && isOwn && !sets.length) saveLast(store, kept);
        }
        if (!here) return;
        if (answer.state === 'ok') {
          setFailed(null);
          countAnswer();
        } else
          setFailed((old) =>
            old?.text === name && old.reason === answer.reason
              ? old
              : { text: name, reason: answer.reason },
          );
      });
      return () => {
        here = false;
      };
    }, [asked, at, isOwn, store]);

    const failure = failed?.text === text ? failed.reason : null;
    const kept = useMemo(() => (answered >= 0 ? find(asked, store) : null), [asked, answered, store]);
    const own = useMemo<BodyShown | null>(
      () =>
        kept && {
          log,
          at: kept.at,
          region: kept.region,
          plan: kept.plan,
          source: agedSource(source, kept, at, failure),
          overview: kept.overview,
        },
      [kept, log, source, at, failure],
    );
    // What was drawn last bridges the moment in which another log has no answer yet.
    const [before, setBefore] = useState({ kept, own });
    if (own && kept !== before.kept) setBefore({ kept, own });

    const none = useMemo<BodyShown>(
      () => ({
        log,
        at,
        region,
        plan,
        // A source that is unknown itself has the better reason, for example an empty log.
        source:
          source.state === 'unknown'
            ? source
            : { state: 'unknown', asOf: null, reason: failure ?? 'Being worked out.' },
        overview: null,
      }),
      [log, at, region, plan, source, failure],
    );
    return own ?? (failure === null ? before.own : null) ?? none;
  };
}
