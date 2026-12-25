import { useMemo, useState } from 'react';
import type { Source } from '../../../components/deck';
import { useNow } from '../../../components/deck/hooks';
import { useLedger } from '../../../ledger/ledgerStore';
import { LEDGER_UNAVAILABLE_LABEL } from '../../../ledger/ledgerContract';
import { runsFromLedger, type DeckRun } from './overviewRuns';
import { SAMPLE, SAMPLE_NOW, SAMPLE_RUNS, SAMPLE_ZONE } from './overviewStory';

export interface OverviewRuns {
  source: Source;
  /** Null when nobody has read them. It is never an empty list. */
  runs: readonly DeckRun[] | null;
  now: number;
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
  const clock = useNow();
  // While the ledger is read again its old rows are not shown, as everywhere else in the app.
  const read =
    ledgerReadStatus !== 'loading' && (ledgerResult?.state === 'live' || ledgerResult?.state === 'cached')
      ? ledgerResult
      : null;
  const live = useMemo(() => (read ? runsFromLedger(read.runs) : null), [read]);

  if (read)
    return {
      source: { state: read.state === 'live' ? 'live' : 'stale', asOf: read.fetched_at },
      runs: live,
      now: clock,
      zone: undefined,
      sample: false,
    };
  if (!bridge) return { source: SAMPLE, runs: SAMPLE_RUNS, now: SAMPLE_NOW, zone: SAMPLE_ZONE, sample: true };
  const reason =
    ledgerReadStatus === 'loading' || ledgerReadStatus === 'idle'
      ? 'Checking the engine ledger'
      : ledgerReadStatus === 'denied'
        ? 'The engine ledger denied access'
        : LEDGER_UNAVAILABLE_LABEL;
  return { source: { state: 'unknown', asOf: null, reason }, runs: null, now: clock, zone: undefined, sample: false };
}
