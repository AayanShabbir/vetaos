import { useEffect, useMemo, useRef, useState } from 'react';
import type { Source } from '../../components/deck';
import { useDomains } from '../../data/domainsStore';
import { DEMO_ACTIVITY } from '../../data/fitness';
import { DEMO_MONEY_PAPER, moneyQuote } from '../../data/money';
import { mergeSources, NO_LIVE_LIST, type Place } from '../inbox/asks';
import { useInbox } from '../inbox/useInbox';
import { buildBrief, type Phase } from './brief';
import {
  changesSince,
  isPartial,
  loadVisit,
  LOOK_MS,
  nextVisit,
  readLook,
  saveVisit,
  type Visit,
} from './visit';

export interface BriefSource {
  name: string;
  source: Source;
}

const SAMPLE: Source = { state: 'sample', asOf: null };
/** In the desktop app a sample never stands beside real records. */
const NOT_MIXED: Source = {
  state: 'unknown',
  asOf: null,
  reason: NO_LIVE_LIST,
};
const OWN = ['School', 'Life', 'Fitness', 'Money'] as const;
/** Where the owner can see for himself what a module knows. */
const HOME = {
  GitHub: { path: '/engine/github' },
  School: { path: '/school' },
  Life: { path: '/life' },
  Fitness: { path: '/fitness' },
  Money: { path: '/money' },
} as const satisfies Record<'GitHub' | (typeof OWN)[number], Place>;

/** Runs the rules over the stores. `at` and `last` are only given by the lab. */
export function useBrief(phase: (now: Date) => Phase, at?: Date, last?: Visit | null) {
  const { inbox, now: clock, desktop, tasks, github } = useInbox();
  const { schoolDueItems, lifeTasks, routineAnchors } = useDomains();
  const now = useMemo(() => at ?? new Date(clock), [at, clock]);
  const pullSource = inbox.readers.find((reader) => reader.id === 'github')!.source;
  const pulls = pullSource.state === 'unknown' ? null : github.pulls;
  const shown = phase(now);

  const sources = useMemo(
    (): BriefSource[] => [
      { name: 'Inbox', source: inbox.source },
      { name: 'GitHub', source: pullSource },
      ...OWN.map((name) => ({ name, source: desktop ? NOT_MIXED : SAMPLE })),
    ],
    [inbox, pullSource, desktop],
  );
  const brief = useMemo(
    () =>
      buildBrief({
        now,
        phase: shown,
        inbox,
        pulls,
        pullState: pullSource.state,
        pullsAsOf: pullSource.asOf,
        own: desktop
          ? null
          : {
              school: schoolDueItems,
              tasks: lifeTasks,
              routine: routineAnchors,
              activity: DEMO_ACTIVITY,
              holdings: DEMO_MONEY_PAPER.holdings,
              quote: moneyQuote,
            },
        unread: sources
          .filter(({ name, source }) => name !== 'Inbox' && source.state === 'unknown')
          .map(({ name, source }) => ({
            name,
            reason: source.reason ?? 'Reason not given.',
            place: HOME[name as keyof typeof HOME],
          })),
      }),
    [
      now,
      shown,
      inbox,
      pulls,
      pullSource,
      desktop,
      sources,
      schoolDueItems,
      lifeTasks,
      routineAnchors,
    ],
  );
  const look = useMemo(
    () =>
      readLook({
        inbox,
        tasks: desktop ? null : tasks,
        pulls,
        pullSource,
        school: desktop ? null : schoolDueItems,
        life: desktop ? null : [...lifeTasks, ...routineAnchors],
      }),
    [inbox, desktop, tasks, pulls, pullSource, schoolDueItems, lifeTasks, routineAnchors],
  );

  // Read once: the page has to keep saying what changed while it is open.
  const [stored] = useState(loadVisit);
  const visit = last === undefined ? stored : last;
  const changes = useMemo(() => (visit ? changesSince(visit, look) : null), [visit, look]);

  const latest = useRef(look);
  useEffect(() => {
    latest.current = look;
  }, [look]);
  const staged = last !== undefined;
  useEffect(() => {
    if (staged) return;
    const came = Date.now();
    const keep = () => {
      if (Date.now() - came >= LOOK_MS) saveVisit(nextVisit(Date.now(), latest.current, stored));
    };
    window.addEventListener('pagehide', keep);
    return () => {
      window.removeEventListener('pagehide', keep);
      keep();
    };
  }, [staged, stored]);

  return {
    now,
    phase: shown,
    brief,
    changes,
    partial: isPartial(look, visit),
    visit,
    sources,
    source: mergeSources(sources),
  };
}
