import { useEffect, useMemo, useRef, useState } from 'react';
import type { Source } from '../../components/deck';
import { useDomains } from '../../data/domainsStore';
import { DEMO_ACTIVITY } from '../../data/fitness';
import { DEMO_MONEY_PAPER, moneyQuote } from '../../data/money';
import { mergeSources } from '../inbox/asks';
import { useInbox } from '../inbox/useInbox';
import { buildBrief, type Phase } from './brief';
import {
  changesSince,
  loadVisit,
  LOOK_MS,
  nextVisit,
  readFacts,
  saveVisit,
  type Visit,
} from './visit';

export interface BriefSource {
  name: string;
  source: Source;
}

const SAMPLE: Source = { state: 'sample', asOf: null };

/** Runs the rules over the stores. `at` and `last` are only given by the lab. */
export function useBrief(phase: (now: Date) => Phase, at?: Date, last?: Visit | null) {
  const { inbox, now: clock, desktop, tasks, github } = useInbox();
  const { schoolDueItems, lifeTasks, routineAnchors } = useDomains();
  const now = useMemo(() => at ?? new Date(clock), [at, clock]);
  const pulls =
    desktop && github.source === 'sample' ? null : 'reason' in github ? null : github.pulls;
  const pullSource = inbox.readers.find((reader) => reader.id === 'github')!.source;
  const shown = phase(now);

  const brief = useMemo(
    () =>
      buildBrief({
        now,
        phase: shown,
        inbox,
        pulls,
        pullState: pullSource.state,
        school: schoolDueItems,
        tasks: lifeTasks,
        routine: routineAnchors,
        activity: DEMO_ACTIVITY,
        holdings: DEMO_MONEY_PAPER.holdings,
        quote: moneyQuote,
      }),
    [now, shown, inbox, pulls, pullSource, schoolDueItems, lifeTasks, routineAnchors],
  );
  const facts = useMemo(
    () =>
      readFacts({
        inbox,
        tasks: desktop ? null : tasks,
        pulls,
        pullState: pullSource.state,
        school: schoolDueItems,
        life: [...lifeTasks, ...routineAnchors],
      }),
    [inbox, desktop, tasks, pulls, pullSource, schoolDueItems, lifeTasks, routineAnchors],
  );

  // Read once: the page has to keep saying what changed while it is open.
  const [stored] = useState(loadVisit);
  const visit = last === undefined ? stored : last;
  const changes = useMemo(() => (visit ? changesSince(visit, facts) : null), [visit, facts]);

  const latest = useRef(facts);
  useEffect(() => {
    latest.current = facts;
  }, [facts]);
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

  const sources: BriefSource[] = [
    { name: 'Inbox', source: inbox.source },
    { name: 'GitHub', source: pullSource },
    { name: 'School', source: SAMPLE },
    { name: 'Life', source: SAMPLE },
    { name: 'Fitness', source: SAMPLE },
    { name: 'Money', source: SAMPLE },
  ];
  return { now, phase: shown, brief, changes, visit, sources, source: mergeSources(sources) };
}
