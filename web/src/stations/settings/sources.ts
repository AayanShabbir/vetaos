import { useEffect, useState } from 'react';
import { useLedger } from '../../ledger/ledgerStore';
import { readStorageMap } from './storageMap';

export interface SourceLine {
  id: string;
  name: string;
  /** What VetaOS reads there. */
  gives: string;
  state: 'connected' | 'old' | 'denied' | 'not connected' | 'unknown';
  /** ISO time of the last answer. Null: it never answered, as far as this page knows. */
  answeredAt: string | null;
  /** Why it is not connected or not known. */
  reason: string | null;
  planned: boolean;
}

const planned = (id: string, name: string, gives: string): SourceLine => ({
  id,
  name,
  gives,
  state: 'not connected',
  answeredAt: null,
  reason: 'No reader is built for it yet',
  planned: true,
});

const PLANNED: readonly SourceLine[] = [
  planned('brightspace', 'Brightspace via MCPHub', 'Courses and due dates'),
  planned('hevy', 'Hevy', 'Workouts'),
  planned('myfitnesspal', 'MyFitnessPal', 'Food'),
  planned('fitdays', 'Fitdays', 'Weight'),
  planned('alpaca', 'Alpaca paper (unverified)', 'Paper trades'),
  planned('savant-olympus', 'Savant Olympus', 'Notes and memory'),
];

export interface Sources {
  lines: readonly SourceLine[];
  reread: () => void;
}

/** Every source, with the time of its last answer where this page can know one. */
export function useSources(): Sources {
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const [store, setStore] = useState(readStorageMap);
  const desktop = Boolean(window.vetaosDesktop);
  const hasLedger = Boolean(window.vetaosDesktop?.listRuns);

  // Only where there is a ledger to ask. A browser has none, and asking would change its label to a fault.
  useEffect(() => {
    if (hasLedger && ledgerReadStatus === 'idle') void refreshLedger();
  }, [hasLedger, ledgerReadStatus, refreshLedger]);

  const answered = ledgerResult && 'fetched_at' in ledgerResult ? ledgerResult.fetched_at : null;
  const ledger: SourceLine = {
    id: 'run-ledger',
    name: 'Run ledger',
    gives: 'What each agent ran',
    planned: false,
    answeredAt: answered,
    ...(!hasLedger
      ? { state: 'not connected' as const, reason: 'Only the desktop app has it' }
      : ledgerReadStatus === 'live'
        ? { state: 'connected' as const, reason: null }
        : ledgerReadStatus === 'cached'
          ? { state: 'old' as const, reason: 'The last answer is over a minute old' }
          : ledgerReadStatus === 'denied'
            ? { state: 'denied' as const, reason: 'It refused this read' }
            : ledgerReadStatus === 'unavailable'
              ? { state: 'not connected' as const, reason: 'It did not answer' }
              : { state: 'unknown' as const, reason: 'Asked, no answer yet' }),
  };
  const settings: SourceLine = {
    id: 'settings-store',
    name: 'Settings store',
    gives: 'Every choice on this screen',
    planned: false,
    state: store.keys ? 'connected' : 'denied',
    answeredAt: store.keys ? store.readAt : null,
    reason: store.keys ? null : 'The browser blocks storage. Choices last until you close the page',
  };
  const engine: SourceLine = {
    id: 'engine-workspaces',
    name: 'Engine workspaces',
    gives: 'Workspaces and tasks',
    planned: false,
    state: 'unknown',
    answeredAt: null,
    reason: 'Engine reads it and does not pass its time to Settings',
  };
  const app: SourceLine = {
    id: 'desktop-app',
    name: 'Desktop app',
    gives: 'The link to this machine',
    planned: false,
    state: desktop ? 'unknown' : 'not connected',
    answeredAt: null,
    reason: desktop ? 'Its link is here. It keeps no time of its last answer' : 'This is a browser window',
  };

  return {
    lines: [settings, ledger, app, engine, ...PLANNED],
    reread: () => {
      setStore(readStorageMap());
      if (hasLedger) void refreshLedger();
    },
  };
}

export const answeredCount = (lines: readonly SourceLine[]) =>
  lines.filter((line) => line.answeredAt !== null).length;
