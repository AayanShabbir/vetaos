import type { DeckTone } from '../../../components/deck';
import type { GateStep, Tone } from '../../../components/kit/kit';
import type { LedgerRun } from '../../../ledger/ledgerContract';
import { formatUtcMinutes } from './when';

export interface RunStateView {
  word: string;
  note: string;
  tone: Tone;
}

export function runStateView(run: LedgerRun): RunStateView {
  if (run.state === 'running') {
    return {
      word: 'Working',
      note: 'In progress. Entry counts are not reported by the ledger.',
      tone: 'ok',
    };
  }
  if (run.state === 'stopping') {
    return {
      word: 'Stopping',
      note: 'Stop in progress. Waiting for the Engine to confirm.',
      tone: 'ok',
    };
  }
  if (run.state === 'queued') {
    return { word: 'Queued', note: 'Waiting to start.', tone: 'idle' };
  }
  if (run.state === 'succeeded') {
    return run.receipt_ref
      ? { word: 'Receipt', note: `Receipt ${run.receipt_ref}`, tone: 'ok' }
      : {
          word: 'Unconfirmed',
          note: 'No ledger receipt. Success is not confirmed.',
          tone: 'wait',
        };
  }
  if (run.state === 'failed') {
    return { word: 'Error', note: 'Run failed.', tone: 'fail' };
  }
  if (run.state === 'cancelled') {
    return run.ended_at
      ? {
          word: 'Stopped',
          note: `Confirmed by Engine ledger at ${formatUtcMinutes(run.ended_at)}.`,
          tone: 'idle',
        }
      : {
          word: 'Cancelled',
          note: 'No end time recorded by the ledger.',
          tone: 'idle',
        };
  }
  return {
    word: 'Unknown outcome',
    note: 'The ledger does not report whether this run started.',
    tone: 'wait',
  };
}

/** The same tone, with white-hot for what runs at this moment. */
export const runTone = (run: LedgerRun): DeckTone =>
  run.state === 'running' || run.state === 'stopping' ? 'run' : runStateView(run).tone;

export function runNotice(run: LedgerRun): string {
  switch (run.state) {
    case 'unknown':
      return 'Outcome unknown. The run may have started. Check the run ledger before approving again. No replay.';
    case 'cancelled':
      return run.ended_at
        ? `Stopped. Confirmed by Engine ledger at ${formatUtcMinutes(run.ended_at)}. Entry counts are not reported by the ledger.`
        : 'Cancelled. The ledger records no end time for this run.';
    case 'succeeded':
      return run.receipt_ref
        ? `Accepted by Engine ledger · receipt ${run.receipt_ref}. A receipt confirms acceptance, not completion.`
        : 'Success is not confirmed · no ledger receipt. Success appears only after a ledger receipt.';
    case 'failed':
      return 'Error · the run failed. Check the run ledger before approving again.';
    case 'running':
      return 'Working · the run is in progress. Stop requires a stop transport.';
    case 'stopping':
      return 'Stopping · the run is ending. A stop is confirmed only by the Engine ledger.';
    case 'queued':
      return 'Queued · the run has not started.';
  }
}

export function runSteps(run: LedgerRun, view: RunStateView): GateStep[] {
  return [
    { label: 'Started', time: formatUtcMinutes(run.started_at), state: 'done' },
    {
      label: view.word,
      detail: view.note,
      state: run.state === 'failed' ? 'fail' : run.state === 'running' || run.state === 'stopping' ? 'now' : 'done',
    },
    {
      label: 'Ended',
      time: run.ended_at ? formatUtcMinutes(run.ended_at) : 'Not recorded',
      state: run.ended_at ? 'done' : 'next',
    },
    { label: 'Receipt', time: run.receipt_ref ?? 'None', state: run.receipt_ref ? 'done' : 'next' },
  ];
}
