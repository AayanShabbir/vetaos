// Types only: this is the source filter.wasm is built from. Nothing of it is in the bundle.
export type { default as FilterSource } from './filter.rs?raw';
import module from './filter.wasm?url&inline';
import { FAILED, WAITS, type StreamLine, type StreamNames } from './lines';

export interface Question {
  /** Null is every tool or run. */
  tools: ReadonlySet<number> | null;
  runs: ReadonlySet<number> | null;
  kinds: ReadonlySet<number> | null;
  text: string;
}

export interface Grid {
  by: 'tool' | 'run';
  lanes: number;
  start: number;
  step: number;
  columns: number;
  /** Lines from this one on are left out: they came in after the pause. */
  until: number;
}

/** Lanes by columns, row after row. */
export interface GridCells {
  lines: Uint32Array;
  failed: Uint32Array;
  waits: Uint32Array;
}

export interface StreamFilter {
  made: 'rust' | 'script';
  push: (lines: readonly StreamLine[], names: StreamNames) => void;
  /** Places of the lines that match, oldest first. Good until the next push or find. `from` goes on after an earlier find. */
  find: (question: Question, from?: number) => Uint32Array;
  /** Uses the last find. A lane does not leave itself out: by tool, the choice of tools is not used. */
  grid: (grid: Grid) => GridCells;
}

/** The text a search looks in. One line, lower case. */
const searched = (line: StreamLine, names: StreamNames) =>
  `${names.runs[line.run]?.name ?? ''} ${names.tools[line.tool] ?? ''} ${line.text}`.toLowerCase().replaceAll('\n', ' ');

/** One line against a question, as the grid asks it: a lane does not leave itself out. For the few open failures. */
export function fitsGrid(line: StreamLine, names: StreamNames, { tools, runs, kinds, text }: Question, by: Grid['by']): boolean {
  const other = by === 'run' ? tools : runs;
  return (
    (!other || other.has(by === 'run' ? line.tool : line.run)) &&
    (!kinds || kinds.has(line.kind)) &&
    searched(line, names).includes(text.toLowerCase())
  );
}

interface Exports {
  memory: WebAssembly.Memory;
  room: (bytes: number) => number;
  push: (count: number, bytes: number) => void;
  find: (from: number, tools: number, kinds: number, anyRun: number, runs: number, wanted: number) => number;
  hits: () => number;
  grid: (byRun: number, lanes: number, start: number, step: number, columns: number, until: number) => number;
}

const HEAD = 8;
const bits = (set: ReadonlySet<number> | null) => (set ? [...set].reduce((all, one) => all | (1 << one), 0) : -1);

export async function rustFilter(source: BufferSource): Promise<StreamFilter> {
  const { instance } = await WebAssembly.instantiate(source);
  const rust = instance.exports as unknown as Exports;
  const encoder = new TextEncoder();
  // Times are kept as 32 bits after the first line, which is enough for 49 days.
  let zero: number | null = null;
  return {
    made: 'rust',
    push(lines, names) {
      if (!lines.length) return;
      zero ??= lines[0]!.at;
      const text = lines.map((line) => searched(line, names)).join('\n');
      const heads = lines.length * HEAD;
      const at = rust.room(heads + text.length * 3);
      const view = new DataView(rust.memory.buffer, at, heads);
      lines.forEach((line, index) => {
        view.setUint32(index * HEAD, Math.max(0, line.at - zero!), true);
        view.setUint16(index * HEAD + 4, line.run, true);
        view.setUint8(index * HEAD + 6, line.tool);
        view.setUint8(index * HEAD + 7, line.kind);
      });
      const { written } = encoder.encodeInto(text, new Uint8Array(rust.memory.buffer, at + heads, text.length * 3));
      rust.push(lines.length, written);
    },
    find({ tools, runs, kinds, text }, from = 0) {
      const wanted = encoder.encode(text.toLowerCase());
      const flags = runs ? Math.max(0, ...runs) + 1 : 0;
      const at = rust.room(flags + wanted.length);
      const input = new Uint8Array(rust.memory.buffer, at, flags + wanted.length);
      input.fill(0, 0, flags);
      for (const run of runs ?? []) input[run] = 1;
      input.set(wanted, flags);
      const count = rust.find(from, bits(tools), bits(kinds), runs ? 0 : 1, flags, wanted.length);
      return new Uint32Array(rust.memory.buffer, rust.hits(), count);
    },
    grid({ by, lanes, start, step, columns, until }) {
      const size = lanes * columns;
      const at = rust.grid(by === 'run' ? 1 : 0, lanes, start - (zero ?? start), step, columns, until);
      const read = new Uint32Array(rust.memory.buffer, at, size * 3);
      const plane = (index: number) => read.slice(index * size, (index + 1) * size);
      return { lines: plane(0), failed: plane(1), waits: plane(2) };
    },
  };
}

/** The same filter in script, for a page whose security policy does not let WebAssembly run. */
export function scriptFilter(): StreamFilter {
  const lines: StreamLine[] = [];
  const texts: string[] = [];
  let hits: number[] = [];
  let asked: Question = { tools: null, runs: null, kinds: null, text: '' };
  const rest = (index: number) => {
    const line = lines[index]!;
    return (!asked.kinds || asked.kinds.has(line.kind)) && texts[index]!.includes(asked.text);
  };
  return {
    made: 'script',
    push(more, names) {
      for (const line of more) {
        lines.push(line);
        texts.push(searched(line, names));
      }
    },
    find(question, from = 0) {
      asked = { ...question, text: question.text.toLowerCase() };
      const { tools, runs } = asked;
      hits = hits.filter((hit) => hit < from);
      for (let index = from; index < lines.length; index += 1) {
        const { tool, run } = lines[index]!;
        if ((!tools || tools.has(tool)) && (!runs || runs.has(run)) && rest(index)) hits.push(index);
      }
      return Uint32Array.from(hits);
    },
    grid({ by, lanes, start, step, columns, until }) {
      const size = lanes * columns;
      const out: GridCells = { lines: new Uint32Array(size), failed: new Uint32Array(size), waits: new Uint32Array(size) };
      const other = by === 'run' ? asked.tools : asked.runs;
      for (let index = 0; index < Math.min(until, lines.length); index += 1) {
        const line = lines[index]!;
        const column = Math.floor((line.at - start) / step);
        const lane = by === 'run' ? line.run : line.tool;
        if (column < 0 || column >= columns || lane >= lanes) continue;
        if ((other && !other.has(by === 'run' ? line.tool : line.run)) || !rest(index)) continue;
        const cell = lane * columns + column;
        out.lines[cell]! += 1;
        if (line.kind === FAILED) out.failed[cell]! += 1;
        else if (line.kind === WAITS) out.waits[cell]! += 1;
      }
      return out;
    },
  };
}

export interface LoadedFilter {
  filter: StreamFilter;
  /** Why it is not the Rust one. */
  reason: string | null;
}

/** The module is inside the bundle, so there is no second request and no file type to serve. */
export async function loadFilter(): Promise<LoadedFilter> {
  try {
    const bytes = Uint8Array.from(atob(module.slice(module.indexOf(',') + 1)), (letter) => letter.charCodeAt(0));
    return { filter: await rustFilter(bytes), reason: null };
  } catch (error) {
    const blocked = typeof WebAssembly === 'undefined' || /unsafe-eval|Content Security|disallowed/i.test(String(error));
    return {
      filter: scriptFilter(),
      reason: blocked ? 'this page does not allow WebAssembly to run' : 'the WebAssembly file could not be read',
    };
  }
}
