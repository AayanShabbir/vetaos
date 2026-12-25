import { useCallback, useEffect, useState } from 'react';
import { readDesktopMachine } from '../../desktop/bridge';
import { useLedger } from '../../ledger/ledgerStore';
import { readStorageMap } from './storageMap';

export interface SourceLine {
  id: string;
  name: string;
  /** What VetaOS reads there. */
  gives: string;
  /** `silent`: it answered before in this session, and not the last time it was asked. */
  state: 'connected' | 'old' | 'silent' | 'denied' | 'not connected' | 'unknown';
  /** ISO time of the last answer, kept when a later read fails. Null: this page has seen none. */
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
  planned('apple-health', 'Apple Health', 'Sleep, heart and steps'),
];

export interface Sources {
  lines: readonly SourceLine[];
  reread: () => void;
}

/**
 * The time of the last answer of each reader. It belongs to the link that gave it, so it lasts as long as the window
 * does, also when this page closes, and a read that fails does not take it away.
 */
const ANSWERS = new WeakMap<object, Map<string, string>>();
const lastAnswer = (link: object | undefined, id: string) => (link && ANSWERS.get(link)?.get(id)) ?? null;
function keepAnswer(link: object | undefined, id: string, at: string): void {
  if (!link) return;
  const kept = ANSWERS.get(link) ?? new Map<string, string>();
  ANSWERS.set(link, kept.set(id, at));
}

/** A reader that did not answer: one that did so before is silent now, not unknown to us. */
const noAnswer = (before: string | null) => ({
  state: before ? ('silent' as const) : ('not connected' as const),
  reason: 'It did not answer',
});

/** Every source, with the time of its last answer where this page can know one. */
export function useSources(): Sources {
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const [store, setStore] = useState(() => {
    const { keys, readAt } = readStorageMap();
    return { open: keys !== null, openAt: keys ? readAt : null };
  });
  // Null: asked, no answer yet. A browser has no machine to ask.
  const [machine, setMachine] = useState<Awaited<ReturnType<typeof readDesktopMachine>> | null>(null);
  const [asked, setAsked] = useState(0);
  const bridge = window.vetaosDesktop as (Record<string, unknown> & typeof window.vetaosDesktop) | undefined;
  const desktop = Boolean(bridge);
  const absent = desktop ? 'This desktop app does not offer it' : 'Only the desktop app has it';
  const hasLedger = Boolean(window.vetaosDesktop?.listRuns);

  // Only where there is a ledger to ask. A browser has none, and asking would change its label to a fault.
  useEffect(() => {
    if (hasLedger && ledgerReadStatus === 'idle') void refreshLedger();
  }, [hasLedger, ledgerReadStatus, refreshLedger]);

  useEffect(() => {
    let left = false;
    const link = window.vetaosDesktop;
    void readDesktopMachine().then((result) => {
      if (result.state === 'live') keepAnswer(link, 'this-machine', result.machine.checkedAt);
      if (!left) setMachine(result);
    });
    return () => {
      left = true;
    };
  }, [asked]);

  const fetchedAt = ledgerResult && 'fetched_at' in ledgerResult ? ledgerResult.fetched_at : null;
  useEffect(() => {
    if (fetchedAt) keepAnswer(window.vetaosDesktop, 'run-ledger', fetchedAt);
  }, [fetchedAt]);

  const ledgerAt = fetchedAt ?? lastAnswer(bridge, 'run-ledger');
  const machineAt = machine?.state === 'live' ? machine.machine.checkedAt : lastAnswer(bridge, 'this-machine');
  const ledger: SourceLine = {
    id: 'run-ledger',
    name: 'Run ledger',
    gives: 'What each agent ran',
    planned: false,
    answeredAt: ledgerAt,
    ...(!hasLedger
      ? { state: 'not connected' as const, reason: absent }
      : ledgerReadStatus === 'live'
        ? { state: 'connected' as const, reason: null }
        : ledgerReadStatus === 'cached'
          ? { state: 'old' as const, reason: 'The last answer is over a minute old' }
          : ledgerReadStatus === 'denied'
            ? { state: 'denied' as const, reason: 'It refused this read' }
            : ledgerReadStatus === 'unavailable'
              ? noAnswer(ledgerAt)
              : { state: 'unknown' as const, reason: 'Asked, no answer yet' }),
  };
  const settings: SourceLine = {
    id: 'settings-store',
    name: 'Settings store',
    gives: 'Every choice on this screen',
    planned: false,
    state: store.open ? 'connected' : 'denied',
    answeredAt: store.openAt,
    reason: store.open ? null : 'The browser blocks storage. Choices last until you close the page',
  };
  const engine: SourceLine = {
    id: 'engine-workspaces',
    name: 'Engine workspaces',
    gives: 'Workspaces and tasks',
    planned: false,
    state: 'unknown',
    answeredAt: null,
    reason: 'Engine reads it, and sends no time here',
  };
  /** Another screen reads it. Asking again from here could start a sign-in, so this page only says who does. */
  const elsewhere = (id: string, name: string, gives: string, there: boolean, screen: string): SourceLine => ({
    id,
    name,
    gives,
    planned: false,
    state: there ? 'unknown' : 'not connected',
    answeredAt: null,
    reason: there ? `${screen} reads it, and sends no time here` : absent,
  });
  const box: SourceLine = {
    id: 'this-machine',
    name: 'This machine',
    gives: 'Processor, memory, system',
    planned: false,
    answeredAt: machineAt,
    ...(typeof bridge?.machine !== 'function'
      ? { state: 'not connected' as const, reason: absent }
      : machine === null
        ? { state: 'unknown' as const, reason: 'Asked, no answer yet' }
        : machine.state === 'live'
          ? { state: 'connected' as const, reason: null }
          : noAnswer(machineAt)),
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

  const reread = useCallback(() => {
    const { keys, readAt } = readStorageMap();
    setStore((before) => ({ open: keys !== null, openAt: keys ? readAt : before.openAt }));
    setAsked((count) => count + 1);
    if (hasLedger) void refreshLedger();
  }, [hasLedger, refreshLedger]);

  return {
    lines: [
      settings,
      box,
      ledger,
      app,
      engine,
      elsewhere('engine-requests', 'Engine requests', 'What you asked agents to do', Boolean(bridge?.dispatch), 'Engine'),
      elsewhere('github', 'GitHub', 'Pull requests and checks', Boolean(bridge?.github), 'The GitHub page'),
      ...PLANNED,
    ],
    reread,
  };
}

export const answeredCount = (lines: readonly SourceLine[]) =>
  lines.filter((line) => line.answeredAt !== null).length;
