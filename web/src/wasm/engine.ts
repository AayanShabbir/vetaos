/** The worker without the worker: it takes a question in text and gives an answer in text. */
import startAnalyze, { answer, Events } from './glue/veta_analyze.js';
import startFit, { day, history, overview, preview } from './glue/veta_fit.js';
// By their own names, because check:src does not know that these belong to the two files above.
import type { InitOutput as AnalyzeModule } from './glue/veta_analyze.d.ts';
import type { InitOutput as FitModule } from './glue/veta_fit.d.ts';

export type ModuleName = 'fit' | 'analyze';

type Call =
  | { call: 'day'; log: string; at: string }
  | { call: 'history'; log: string; at: string; weeks: number }
  | { call: 'preview'; log: string; plan: string }
  | { call: 'overview'; log: string; at: string; region: string; plan: string }
  | { call: 'answer'; command: string; input: string }
  /** `list` is the number that the page gave to a list of events. */
  | { call: 'add'; list: number; events: string }
  | { call: 'ask'; list: number; command: string; input: string }
  | { call: 'free'; list: number };

export type Question = Call;
export type Ask = Call & { id: number; module: ModuleName; url: string };

export type Reply = { id: number } & (
  | { state: 'ok'; text: string; ms: number }
  | { state: 'refused' | 'unavailable' | 'crashed'; reason: string }
);

/** `load` gives the bytes of a module, or throws an error whose text can be shown. */
export function createEngine(load: (url: string) => Promise<BufferSource>) {
  const started: Partial<Record<ModuleName, Promise<FitModule | AnalyzeModule>>> = {};
  const lists = new Map<number, Events>();

  async function start(name: ModuleName, url: string) {
    if (typeof WebAssembly === 'undefined') throw new Error('This browser has no WebAssembly.');
    const bytes = await load(url);
    try {
      return await (name === 'fit' ? startFit : startAnalyze)({ module_or_path: bytes });
    } catch (error) {
      const blocked = /content security policy|unsafe-eval/i.test(String(error));
      throw new Error(
        blocked
          ? 'The content policy of this page does not allow WebAssembly.'
          : 'The file is not a module that runs here.',
        { cause: error },
      );
    }
  }

  function listOf(id: number): Events {
    let list = lists.get(id);
    if (!list) lists.set(id, (list = new Events()));
    return list;
  }

  function run(ask: Question): string {
    switch (ask.call) {
      case 'day':
        return day(ask.log, ask.at);
      case 'history':
        return history(ask.log, ask.at, ask.weeks);
      case 'preview':
        return preview(ask.log, ask.plan);
      case 'overview':
        return overview(ask.log, ask.at, ask.region, ask.plan);
      case 'answer':
        return answer(ask.command, ask.input);
      case 'add':
        return String(listOf(ask.list).add(ask.events));
      case 'ask':
        return listOf(ask.list).answer(ask.command, ask.input);
      case 'free':
        lists.get(ask.list)?.free();
        lists.delete(ask.list);
        return 'null';
    }
  }

  return async (ask: Ask): Promise<Reply> => {
    const { id, module: name } = ask;
    try {
      // A module that did not load is tried again with the next question.
      await (started[name] ??= start(name, ask.url));
    } catch (error) {
      delete started[name];
      return { id, state: 'unavailable', reason: (error as Error).message };
    }
    const from = performance.now();
    try {
      const text = run(ask);
      return { id, state: 'ok', text, ms: performance.now() - from };
    } catch (error) {
      // After a trap the memory of the module cannot be trusted any more.
      if (error instanceof WebAssembly.RuntimeError)
        return { id, state: 'crashed', reason: 'The module stopped.' };
      return { id, state: 'refused', reason: (error as Error).message };
    }
  };
}
