import { LEDGER_UNAVAILABLE_LABEL, type LedgerReadResult } from '../ledger/ledgerContract';
import type { LedgerReadStatus } from '../ledger/ledgerStore';

/** The shape beside the words, so that the colour is not the only sign. */
export const LEDGER_MARK: Record<LedgerReadStatus, string> = {
  live: '●',
  cached: '◆',
  unavailable: '◆',
  denied: '◆',
  loading: '○',
  idle: '○',
};

function formatLedgerStamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

function formatLedgerAge(now: Date, iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown age';
  const diffSec = Math.max(0, Math.floor((now.getTime() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 48) return `${diffHours}h ago`;
  return `${Math.floor(diffHours / 24)}d ago`;
}

export function formatLedgerFooter(
  status: LedgerReadStatus,
  result: LedgerReadResult | null,
  now: Date,
): string {
  if (
    (status === 'live' || status === 'cached') &&
    result &&
    (result.state === 'live' || result.state === 'cached')
  ) {
    const active = result.runs.filter((run) => run.state === 'running').length;
    const queued = result.runs.filter((run) => run.state === 'queued').length;
    const prefix = status === 'cached' ? 'Cached' : 'Live';
    const activeLabel = active === 1 ? '1 active run' : `${active} active runs`;
    return `${prefix} · ${activeLabel} · Queue ${queued} · as of ${formatLedgerStamp(
      result.fetched_at,
    )} · ${formatLedgerAge(now, result.fetched_at)}`;
  }
  if (status === 'loading') return 'Checking · Engine ledger';
  if (status === 'idle') return 'Unprobed · Engine ledger';
  if (status === 'denied') return 'Access denied';
  return LEDGER_UNAVAILABLE_LABEL;
}
