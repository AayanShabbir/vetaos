import { describe, expect, it } from 'vitest';
import { loadFilter, scriptFilter, type Question } from './filter';
import type { StreamLine } from './lines';

const names = { runs: [{ name: 'run-1', by: 'Claude' }, { name: 'run-2', by: null }, { name: 'run-3', by: null }], tools: ['read', 'tests', 'git'] };
const WORDS = ['Alpha', 'beta', 'Größe', '→ done', 'two\nlines', '', 'exit 1', 'aab ab'];

/** The same lines each time, in an order that has no pattern. */
function makeLines(count: number): StreamLine[] {
  let state = 7;
  const next = (below: number) => (state = (state * 48_271) % 2_147_483_647) % below;
  let at = 1_800_000_000_000;
  return Array.from({ length: count }, () => ({
    at: (at += next(900)),
    run: next(3),
    tool: next(3),
    kind: next(6),
    text: `${WORDS[next(8)]} ${WORDS[next(8)]}`,
    took: null,
  }));
}

const any: Question = { tools: null, runs: null, kinds: null, text: '' };
const QUESTIONS: Question[] = [
  any,
  { ...any, text: 'AB' },
  { ...any, text: 'größe' },
  { ...any, text: '→' },
  { ...any, text: 'two lines' },
  { ...any, text: 'run-2 tests' },
  { ...any, text: 'nowhere' },
  { ...any, tools: new Set([1]) },
  { ...any, runs: new Set([0, 2]) },
  { ...any, kinds: new Set([4]) },
  { tools: new Set([0, 2]), runs: new Set([1]), kinds: new Set([0, 4, 5]), text: 'a' },
];

describe('the stream filter', () => {
  it('runs in Rust where WebAssembly is allowed', async () => {
    const { filter, reason } = await loadFilter();
    expect([filter.made, reason]).toEqual(['rust', null]);
  });

  it('gives the same answer in Rust and in script, at once and line after line', async () => {
    const lines = makeLines(3000);
    const { filter: rust } = await loadFilter();
    const { filter: step } = await loadFilter();
    const script = scriptFilter();
    rust.push(lines, names);
    script.push(lines, names);
    step.push(lines.slice(0, 1000), names);
    const first = lines[0]!.at;
    for (const question of QUESTIONS) {
      const wanted = [...script.find(question)];
      expect([...rust.find(question)]).toEqual(wanted);
      for (const by of ['tool', 'run'] as const) {
        for (const start of [first - 7000, first, first + 50_500]) {
          const grid = { by, lanes: 3, start, step: 10_000, columns: 40, until: 2500 };
          expect(rust.grid(grid)).toEqual(script.grid(grid));
        }
      }
    }
    const last = QUESTIONS.at(-1)!;
    step.find(last);
    for (let from = 1000; from < 3000; from += 500) {
      step.push(lines.slice(from, from + 500), names);
      step.find(last, from);
    }
    expect([...step.find(last, 3000)]).toEqual([...script.find(last)]);
  });
});
