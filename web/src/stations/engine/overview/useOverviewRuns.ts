import { useMemo, useState } from 'react';
import type { Source } from '../../../components/deck';
import { useLedger } from '../../../ledger/ledgerStore';
import { LEDGER_MAX_LIMIT, LEDGER_UNAVAILABLE_LABEL } from '../../../ledger/ledgerContract';
import { clockText, runsFromLedger, type DeckRun } from './overviewRuns';
import { SAMPLE, SAMPLE_NOW, SAMPLE_RUNS, SAMPLE_ZONE } from './overviewStory';
import { useMinute } from './useMinute';

export interface OverviewRuns {
  source: Source;
  /** Null when nobody has read them. It is never an empty list. */
  runs: readonly DeckRun[] | null;
  /** The moment the runs are true for: now, or for a stale read the moment it was read. */
  now: number;
  /** What the right end of a time axis says. */
  edge: string;
  /** The real time, for what is not in the ledger. */
  clock: number;
  /** Time zone for the clock times. Undefined is the zone of the viewer. */
  zone: string | undefined;
  sample: boolean;
}

/**
 * The runs of the Engine ledger. The sample stands in only where there is no desktop app at all;
 * with the app, a ledger that cannot be read is UNKNOWN.
 */
export function useOverviewRuns(): OverviewRuns {
  const [bridge] = useState(() => Boolean(window.vetaosDesktop));
  const { ledgerReadStatus, ledgerResult } = useLedger();
  const clock = useMinute(bridge);
  // While the ledger is read again its old rows are not shown, as everywhere else in the app.
  const read =
    ledgerReadStatus !== 'loading' && (ledgerResult?.state === 'live' || ledgerResult?.state === 'cached')
      ? ledgerResult
      : null;
  const live = useMemo(() => (read ? runsFromLedger(read.runs) : null), [read]);

  if (read) {
    const asOf = Date.parse(read.fetched_at);
    const fresh = read.state === 'live';
    return {
      source: {
        state: fresh ? 'live' : 'stale',
        asOf: read.fetched_at,
        reason:
          read.runs.length >= LEDGER_MAX_LIMIT ? `Only the newest ${LEDGER_MAX_LIMIT} runs are read; older ones are not counted` : undefined,
      },
      runs: live,
      // An old read says nothing about the time since, so its runs are not drawn on to the present.
      now: fresh ? Math.max(clock, asOf) : asOf,
      edge: fresh ? 'now' : clockText(asOf),
      clock,
      zone: undefined,
      sample: false,
    };
  }
  if (!bridge) return { source: SAMPLE, runs: SAMPLE_RUNS, now: SAMPLE_NOW, edge: 'now', clock, zone: SAMPLE_ZONE, sample: true };
  const reason =
    ledgerReadStatus === 'loading'
      ? 'Checking the engine ledger'
      : ledgerReadStatus === 'idle'
        ? 'Unprobed · no ledger read has run'
      : ledgerReadStatus === 'denied'
        ? 'The engine ledger denied access'
        : LEDGER_UNAVAILABLE_LABEL;
  return { source: { state: 'unknown', asOf: null, reason }, runs: null, now: clock, edge: 'now', clock, zone: undefined, sample: false };
}
