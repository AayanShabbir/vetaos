import { FAILED, KINDS, type StreamLine, type StreamRun } from './lines';

/**
 * A made-up session of five agents, so that the screen can be seen full. No source sends agent lines
 * yet. It is the same on every visit, and the screen always marks it as SAMPLE.
 */
export const SAMPLE_LINES = 100_000;
/** Time from the first line to line 100,000. The test holds it to what the session gives. */
export const SAMPLE_SPAN = 12_301_669;

export const SAMPLE_TOOLS = [
  'message',
  'read_file',
  'search_text',
  'edit_file',
  'run_command',
  'run_tests',
  'git',
  'browser',
  'fetch_page',
  'ask_owner',
] as const;

type Tool = (typeof SAMPLE_TOOLS)[number];
type Timed = Omit<StreamLine, 'at'> & { after: number };

const [SAYS, CALL, OUTPUT, DONE, , WAIT] = KINDS.map((_, index) => index) as [number, number, number, number, number, number];
const AGENTS = ['Claude', 'Codex', 'Hermes', 'AGY', 'DeepSeek'] as const;

const FILES = [
  'web/src/shell/useStation.ts',
  'web/src/data/engineStore.tsx',
  'web/src/components/deck/Panel.tsx',
  'web/src/tokens/tokens.css',
  'web/src/stations/life/LifeToday.tsx',
  'engine/veta_engine/api.py',
  'engine/veta_engine/ledger.py',
  'rust/veta-core/src/lib.rs',
  'rust/veta-stop/src/main.rs',
  'runner/shared_tool.py',
  'docs/approval.md',
  'server.py',
] as const;
const WORDS = ['registerActions', 'fetched_at', 'readLedgerRuns', 'stopRun', 'useNow', 'maxAgeMs', 'gate_state', 'depends_on'] as const;
const SAID = [
  'The two readers disagree on the time zone. I will look at the older one first.',
  'This test covers the empty state only, so I am adding one with a failed read.',
  'The change is smaller than the plan said. No new dependency is needed.',
  'I will leave the public name as it is, because three other files use it.',
  'Next: run the tests that touch the ledger, then the whole set.',
  'The build is clean. I am checking the picture at the narrow width.',
] as const;
const ASKS = [
  'May I run the migration on the local database?',
  'May I delete the two files that nothing imports?',
  'May I push this branch for review?',
] as const;
const COMMANDS = ['npm run build', 'npm run lint', 'cargo build --release', 'npx tsc --noEmit', 'python3 -m ruff check engine'] as const;

type Random = () => number;

/** A small seeded generator (mulberry32), so that the session is the same each time. */
function seeded(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** What one call prints, and how it ends. */
interface Script {
  ask: string;
  /** How many lines of output, and the time between two of them. */
  lines: number;
  pace: number;
  line: (index: number) => string;
  good: string;
  bad: string;
  /** Chance that it fails, before the run's own luck. */
  risk: number;
}

function script(tool: Tool, random: Random): Script {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const between = (low: number, high: number) => Math.round(low + random() * (high - low));
  const file = pick(FILES);
  const word = pick(WORDS);
  const quiet = { lines: 0, pace: 0, line: () => '', bad: '', risk: 0 };
  switch (tool) {
    case 'read_file':
      return { ...quiet, ask: file, lines: 1, pace: 60, line: () => `lines 1 to ${between(40, 640)}`, good: `read ${file}` };
    case 'search_text': {
      const found = between(2, 14);
      return {
        ...quiet,
        ask: `"${word}" in web/src`,
        lines: found,
        pace: 14,
        line: () => `${pick(FILES)}:${between(3, 580)}: ${word}`,
        good: `${found} matches`,
      };
    }
    case 'edit_file':
      return {
        ...quiet,
        ask: file,
        pace: 90,
        good: `${file}: ${between(1, 48)} lines added, ${between(0, 30)} removed`,
        bad: `${file}: the text to replace is not in the file`,
        risk: 0.004,
      };
    case 'run_command': {
      const command = pick(COMMANDS);
      return {
        ask: command,
        lines: between(12, 90),
        pace: between(60, 420),
        line: (index) => (index % 4 ? `compiled ${pick(FILES)} in ${between(8, 900)} ms` : `step ${index / 4 + 1}: ${between(20, 480)} modules ready`),
        good: `${command}: exit 0`,
        bad: `${command}: exit 1, ${pick(FILES)} line ${between(4, 420)}: type mismatch`,
        risk: 0.01,
      };
    }
    case 'run_tests': {
      const files = between(40, 260);
      return {
        ask: 'npx vitest run',
        lines: files,
        pace: between(70, 320),
        line: () => `passed ${pick(FILES).replace(/\.\w+$/, '.test')} · ${between(2, 38)} tests · ${between(4, 940)} ms`,
        good: `${files} files passed`,
        bad: `${between(1, 4)} of ${files} files failed, first: ${pick(FILES).replace(/\.\w+$/, '.test')} expected ${between(2, 9)}, received ${between(10, 14)}`,
        risk: 0.03,
      };
    }
    case 'git':
      return { ...quiet, ask: pick(['git status --short', 'git diff --stat', 'git log --oneline -5']), lines: between(2, 7), pace: 12, line: () => `M ${pick(FILES)}`, good: 'exit 0' };
    case 'browser':
      return { ...quiet, ask: `open /engine/${pick(['plan', 'fleet', 'map', 'approval'])} at 1440 by 900`, lines: between(2, 4), pace: 620, line: () => `${between(80, 420)} elements drawn`, good: 'picture taken' };
    case 'fetch_page':
      return { ...quiet, ask: 'the React page on useSyncExternalStore', pace: 1400, good: `${between(12, 90)} KB read`, bad: 'no answer in 30 s', risk: 0.02 };
    default:
      return { ...quiet, ask: '', good: '' };
  }
}

const NEXT: ReadonlyArray<readonly [Tool, number]> = [
  ['message', 20],
  ['read_file', 24],
  ['search_text', 14],
  ['edit_file', 15],
  ['run_command', 9],
  ['run_tests', 5],
  ['git', 6],
  ['browser', 4],
  ['fetch_page', 2.4],
  ['ask_owner', 0.6],
];
const WEIGHT = NEXT.reduce((sum, [, weight]) => sum + weight, 0);

/** One agent, run after run, without an end. `after` is the time since the session began. */
function* agent(random: Random, by: string, start: number, runs: StreamRun[]): Generator<Timed, never> {
  let after = start;
  for (;;) {
    const run = runs.push({ name: `run-${101 + runs.length}`, by }) - 1;
    const luck = random() < 0.3 ? 4 : 0.5;
    const end = after + (50 + random() * 110) * 60_000;
    const line = (tool: Tool, kind: number, text: string, took: number | null = null): Timed => ({
      after,
      run,
      tool: SAMPLE_TOOLS.indexOf(tool),
      kind,
      text,
      took,
    });
    yield line('message', SAYS, 'Run started. I am reading the brief.');
    while (after < end) {
      after += 400 + random() ** 3 * 16_000;
      let left = random() * WEIGHT;
      const tool = NEXT.find(([, weight]) => (left -= weight) < 0)?.[0] ?? 'message';
      if (tool === 'message') {
        yield line(tool, SAYS, SAID[Math.floor(random() * SAID.length)]!);
        continue;
      }
      if (tool === 'ask_owner') {
        yield line(tool, WAIT, ASKS[Math.floor(random() * ASKS.length)]!);
        after += (1 + random() * 7) * 60_000;
        yield line(tool, DONE, 'the owner said yes');
        continue;
      }
      const { ask, lines, pace, line: output, good, bad, risk } = script(tool, random);
      const fails = random() < risk * luck;
      const began = after;
      yield line(tool, CALL, ask);
      const until = fails ? Math.ceil(lines * random()) : lines;
      for (let index = 0; index < until; index += 1) {
        after += pace * (0.4 + random() * 1.2);
        yield line(tool, OUTPUT, output(index));
      }
      after += pace * (0.5 + random()) + 8;
      yield line(tool, fails ? FAILED : DONE, fails ? bad : good, after - began);
    }
    yield line('message', DONE, 'Run finished. The result waits in Approval.');
    after += (2 + random() * 14) * 60_000;
  }
}

/** The lines of all agents in the order of time. `runs` fills up as new runs begin. */
export function sampleSession(): { runs: StreamRun[]; next: () => Timed } {
  const runs: StreamRun[] = [];
  const agents = AGENTS.map((by, index) => agent(seeded(4021 + index * 97), by, index * 210_000, runs));
  const heads = agents.map((one) => one.next().value);
  return {
    runs,
    next() {
      let first = 0;
      for (let index = 1; index < heads.length; index += 1) {
        if (heads[index]!.after < heads[first]!.after) first = index;
      }
      const line = heads[first]!;
      heads[first] = agents[first]!.next().value;
      return line;
    },
  };
}
