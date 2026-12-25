import type { Tone } from '../../../components/kit/kit';
import { RIG_SNAPSHOT } from '../../../data/engine';
import { RECENT_RUNS, type HarnessProvenance } from '../../../data/engineProvenance';
import type { WorkspaceReadStatus } from '../../../data/engineStore';
import {
  desktopLedgerTransport,
  hasDesktopLocalStoreBridge,
  hasDesktopWorkspaceBridge,
} from '../../../desktop/bridge';
import type { LedgerReadResult } from '../../../ledger/ledgerContract';
import type { LedgerReadStatus } from '../../../ledger/ledgerStore';
import type { Workspace } from '../../../workspace/readContract';
import { HARNESS_SAMPLE, type HarnessSample } from '../overview/overviewSample';

export type MachineId = 'Mac' | 'Rig' | 'Cloud';

export interface MachineInfo {
  id: MachineId;
  role: string;
  /** OS family only. Hardware and addresses come from a local read, never from the source. */
  known: string;
  /** Names of the services this machine runs. Ports come from a local read. */
  services: string;
  note?: string;
}

export const MACHINE_FACTS: readonly MachineInfo[] = [
  {
    id: 'Mac',
    role: 'Owner workstation',
    known: 'macOS · hardware not read yet',
    services: 'Model server · Knowledge API · Gateway',
  },
  {
    id: 'Rig',
    role: 'Linux worker',
    known: `${RIG_SNAPSHOT.os} · hardware not read yet`,
    services: 'Chamber · REST bridge · Broker',
    note: `Uptime and link: ${RIG_SNAPSHOT.uptime.toLowerCase()}`,
  },
  {
    id: 'Cloud',
    role: 'Hosted model APIs',
    known: 'No local hardware · provider APIs',
    services: 'Anthropic · OpenAI · Perplexity · DeepSeek · xAI',
  },
];

export function sampleFor(harness: HarnessProvenance): HarnessSample | undefined {
  return harness.cluster === 'unavailable' ? undefined : HARNESS_SAMPLE[harness.id];
}

export function harnessesOnMachine(
  harnesses: readonly HarnessProvenance[],
  machine: MachineId,
): HarnessProvenance[] {
  return harnesses.filter((h) => sampleFor(h)?.machine === machine);
}

export type ServiceWord = 'Up' | 'Down' | 'Denied' | 'Not checked' | 'Checking';

export interface ServiceReading {
  word: ServiceWord;
  tone: Tone;
  detail: string;
}

export function formatUtcStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())} UTC`;
}

export function formatUtcClock(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function formatDuration(startedAt: string, endedAt: string | null): string {
  if (!endedAt) return '—';
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—';
  const sec = Math.round((end - start) / 1000);
  if (sec < 60) return `${sec}s`;
  const minutes = Math.floor(sec / 60);
  const rest = sec % 60;
  if (minutes < 60) return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}h ${rem}m` : `${hours}h`;
}

function secondsBetween(startedAt: string, endedAt: string | null): number | null {
  const seconds = endedAt ? (Date.parse(endedAt) - Date.parse(startedAt)) / 1000 : Number.NaN;
  return seconds >= 0 ? seconds : null;
}

/** Seconds in an example text like "1m 12s". */
function secondsIn(text: string): number | null {
  const [, minutes, seconds] = /^(?:(\d+)m)? ?(?:(\d+)s)?$/.exec(text) ?? [];
  return minutes || seconds ? Number(minutes ?? 0) * 60 + Number(seconds ?? 0) : null;
}

export interface RunRow {
  key: string;
  time: string;
  title: string;
  state: string;
  tone: Tone;
  duration: string;
  /** How long it took. Null while it runs, or when the end is not known. */
  seconds: number | null;
}

const RUN_LIMIT = 8;

const RUN_TONES: Record<string, Tone> = {
  succeeded: 'ok',
  failed: 'fail',
  running: 'ok',
  stopping: 'wait',
  queued: 'idle',
  cancelled: 'idle',
  unknown: 'idle',
};

export function ledgerRunRows(result: LedgerReadResult | null, limit = RUN_LIMIT): RunRow[] {
  if (!result || (result.state !== 'live' && result.state !== 'cached')) return [];
  return [...result.runs]
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .slice(0, limit)
    .map((run) => ({
      key: run.run_id,
      time: formatUtcClock(run.started_at),
      title: run.command_id || run.run_id,
      state: run.state,
      tone: RUN_TONES[run.state] ?? 'idle',
      duration: formatDuration(run.started_at, run.ended_at),
      seconds: secondsBetween(run.started_at, run.ended_at),
    }));
}

export function exampleRunRows(limit = RUN_LIMIT): RunRow[] {
  return RECENT_RUNS.slice(0, limit).map((run) => ({
    key: `${run.time}-${run.title}`,
    time: run.time,
    title: run.title,
    state: run.result,
    tone: run.result === 'fail' ? 'fail' : 'ok',
    duration: run.dur,
    seconds: secondsIn(run.dur),
  }));
}

const stampOrUnknown = (iso: string | null | undefined) => formatUtcStamp(iso) ?? 'time not reported';

export function knowledgeServiceReading(
  status: WorkspaceReadStatus,
  workspaces: readonly Workspace[],
  fetchedAt: string | null,
): ServiceReading {
  if (status === 'idle') {
    return { word: 'Not checked', tone: 'idle', detail: 'No knowledge read has run in this session.' };
  }
  if (status === 'loading') {
    return { word: 'Checking', tone: 'wait', detail: 'Reading the Savant snapshot.' };
  }
  if (status === 'denied') {
    return { word: 'Denied', tone: 'fail', detail: 'Savant refused the workspace read.' };
  }
  if (status === 'unavailable') {
    return { word: 'Down', tone: 'fail', detail: 'Savant snapshot could not be read.' };
  }
  const open = workspaces.filter((w) => w.status === 'open').length;
  return {
    word: 'Up',
    tone: status === 'live' ? 'ok' : 'wait',
    detail: `${workspaces.length} workspaces · ${open} open · ${status === 'cached' ? 'Cached' : 'Live'} ${stampOrUnknown(fetchedAt)}`,
  };
}

export function ledgerServiceReading(
  status: LedgerReadStatus,
  result: LedgerReadResult | null,
): ServiceReading {
  if (status === 'idle') {
    return { word: 'Not checked', tone: 'idle', detail: 'No ledger read has run in this session.' };
  }
  if (status === 'loading') {
    return { word: 'Checking', tone: 'wait', detail: 'Reading the Engine ledger.' };
  }
  if (status === 'denied') {
    return { word: 'Denied', tone: 'fail', detail: 'The Engine ledger refused the read.' };
  }
  if (status === 'unavailable' || !result || (result.state !== 'live' && result.state !== 'cached')) {
    return { word: 'Down', tone: 'fail', detail: 'Engine ledger could not be read.' };
  }
  const active = result.runs.filter((run) => run.state === 'running').length;
  const queued = result.runs.filter((run) => run.state === 'queued').length;
  return {
    word: 'Up',
    tone: result.state === 'live' ? 'ok' : 'wait',
    detail: `${result.runs.length} runs · ${active} active · ${queued} queued · ${
      result.state === 'cached' ? 'Cached' : 'Live'
    } ${stampOrUnknown(result.fetched_at)}`,
  };
}

export type GithubSource = 'sample' | 'live' | 'cached' | 'denied' | 'unavailable';

export interface GithubReadInput {
  source: GithubSource;
  pulls: readonly unknown[];
  fetchedAt?: string | null;
  reason?: string;
}

export function githubServiceReading(read: GithubReadInput): ServiceReading {
  if (read.source === 'sample') {
    return { word: 'Not checked', tone: 'idle', detail: 'No GitHub bridge in this window.' };
  }
  if (read.source === 'denied') {
    return { word: 'Denied', tone: 'fail', detail: read.reason ?? 'GitHub refused the read.' };
  }
  if (read.source === 'unavailable') {
    if (read.reason?.startsWith('Reading GitHub')) {
      return { word: 'Checking', tone: 'wait', detail: 'Reading open pull requests.' };
    }
    return { word: 'Down', tone: 'fail', detail: read.reason ?? 'GitHub could not be read.' };
  }
  const stamp = read.fetchedAt ? ` ${stampOrUnknown(read.fetchedAt)}` : '';
  return {
    word: 'Up',
    tone: read.source === 'live' ? 'ok' : 'wait',
    detail: `${read.pulls.length} open pull requests · ${read.source === 'cached' ? 'Cached' : 'Live'}${stamp}`,
  };
}

export function engineServiceReading(): ServiceReading {
  if (typeof window === 'undefined') {
    return { word: 'Not checked', tone: 'idle', detail: 'No window to read the desktop bridge.' };
  }
  const wired =
    hasDesktopWorkspaceBridge() ||
    hasDesktopLocalStoreBridge() ||
    desktopLedgerTransport() !== null;
  return wired
    ? { word: 'Up', tone: 'ok', detail: 'Desktop engine bridge is present in this window.' }
    : { word: 'Not checked', tone: 'idle', detail: 'No desktop engine bridge in this window.' };
}

export interface KnowledgeSummary {
  has: boolean;
  stamp: string | null;
  workspaces: number | null;
  open: number | null;
  names: string[];
}

export function knowledgeSummary(
  status: WorkspaceReadStatus,
  workspaces: readonly Workspace[],
  fetchedAt: string | null,
): KnowledgeSummary {
  const has = status === 'live' || status === 'cached';
  if (!has) {
    return { has: false, stamp: null, workspaces: null, open: null, names: [] };
  }
  const open = workspaces.filter((w) => w.status === 'open');
  return {
    has: true,
    stamp: formatUtcStamp(fetchedAt) ?? 'time not reported',
    workspaces: workspaces.length,
    open: open.length,
    names: open.slice(0, 3).map((w) => w.name),
  };
}
