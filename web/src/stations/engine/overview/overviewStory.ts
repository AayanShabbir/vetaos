/**
 * Sample data for the graphics of the Overview, made for this screen. It continues the example pipeline
 * in data/savant.ts on the example day, 23 Dec 2026, with the clock stopped at 11:30 UTC.
 * Every panel that shows it says SAMPLE.
 */
import type { Source } from '../../../components/deck';
import type { LedgerRunState } from '../../../ledger/ledgerContract';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { canonicalHarnessName, HARNESS_SPECS } from '../../../data/harnesses';
import type { DeckRun } from './overviewRuns';

export const SAMPLE: Source = { state: 'sample', asOf: null };
export const SAMPLE_ZONE = 'UTC';

const at = (clock: string, day = 23) => Date.parse(`2026-12-${day}T${clock}Z`);
export const SAMPLE_NOW = at('11:30:00');

const toolId = (name: string) => HARNESS_SPECS.find((spec) => spec.name === canonicalHarnessName(name))?.id ?? null;

/** Busy at the start, quieter in the middle, busy before the end: the shape of a run that reads, thinks and writes. */
function beat(seed: number, minutes: number): number[] {
  return Array.from({ length: Math.max(1, Math.ceil(minutes)) }, (_, minute) => {
    const wave = Math.abs(Math.sin((minute + 1) * 12.9898 + seed * 78.233) * 43_758.5453);
    const place = minutes > 1 ? minute / (minutes - 1) : 0;
    return Math.round(3 + 14 * Math.abs(place - 0.45) + (wave - Math.floor(wave)) * 14);
  });
}

type Line = [name: string, tool: string, from: string, to: string | null, state: LedgerRunState, waitsFrom?: string];

/** A name that starts with "demo-" is a task of the example pipeline; its title and tool come from there. */
const LINES: readonly Line[] = [
  ['Sum up the night', 'Grok', '05:48:00', '05:55:20', 'succeeded'],
  ['Night test run', 'Hermes', '06:02:00', '06:49:10', 'succeeded'],
  ['Read the release notes', 'Perplexity', '07:30:00', '07:41:30', 'succeeded'],
  ['demo-t01', '', '09:10:02', '09:18:14', 'succeeded'],
  ['demo-t02', '', '09:22:11', '09:29:16', 'succeeded'],
  ['demo-t03', '', '09:31:02', '09:42:07', 'succeeded'],
  ['demo-t04', '', '09:31:05', '09:40:55', 'succeeded'],
  ['demo-t05', '', '09:44:10', '09:51:25', 'succeeded'],
  ['Check patch #39', 'Codex', '10:31:10', '10:43:00', 'succeeded'],
  ['Search prior art', 'Perplexity', '10:33:00', '10:41:20', 'succeeded'],
  ['Read the shell styles', 'AGY', '10:36:30', '10:47:00', 'succeeded'],
  ['Sort the test output', 'DeepSeek', '10:44:00', '10:51:40', 'succeeded'],
  ['demo-t06', '', '10:48:04', null, 'running', '11:02:24'],
  ['Compare model notes', 'Grok', '10:52:00', '10:58:30', 'succeeded'],
  ['Check patch #42', 'Codex', '10:58:00', '11:06:10', 'failed'],
  ['demo-t07', '', '11:10:05', '11:14:53', 'succeeded'],
  ['demo-s02', '', '11:22:16', null, 'running', '11:29:10'],
  ['demo-t08', '', '11:28:16', null, 'queued'],
];

export const SAMPLE_RUNS: readonly DeckRun[] = LINES.map(([name, tool, from, to, state, waits], index) => {
  const task = DEMO_SNAPSHOT.tasks.find((item) => item.task_id === name);
  const start = at(from);
  const end = to === null ? null : at(to);
  const waitsFrom = waits ? at(waits) : undefined;
  return {
    id: `sample-${index + 1}`,
    title: task?.title ?? name,
    tool: toolId(task?.harness ?? tool),
    state,
    start,
    end,
    waitsFrom,
    taskId: task?.task_id,
    beat: state === 'queued' ? undefined : beat(index + 1, ((waitsFrom ?? end ?? SAMPLE_NOW) - start) / 60_000),
  };
});

/** Calls an hour over the last hours, and when the plan starts again. Used and limit are in overviewSample.ts. */
export const LIMIT_PACE: Record<string, { perHour: number | null; resetsAt: number }> = {
  claude: { perHour: 7.3, resetsAt: at('00:00:00', 24) },
  codex: { perHour: 2.4, resetsAt: at('06:00:00', 24) },
  perplexity: { perHour: 1.5, resetsAt: at('00:00:00', 24) },
  antigravity: { perHour: 3, resetsAt: at('00:00:00', 24) },
  deepseek: { perHour: 13.5, resetsAt: at('00:00:00', 24) },
  grok: { perHour: null, resetsAt: at('06:00:00', 24) },
  opencode: { perHour: null, resetsAt: at('00:00:00', 24) },
  hermes: { perHour: 4.2, resetsAt: at('12:00:00') },
};

/** Since when each example alert has waited. */
export const SAMPLE_WAITS = {
  plan: at('10:49:00'),
  pull: at('11:02:24'),
  signIn: at('09:12:00'),
  history: at('08:12:00'),
  cached: at('11:30:00', 21),
};
