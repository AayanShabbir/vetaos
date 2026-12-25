import type { VetaClient, VetaDelta } from '../../shell/veta/client';

/**
 * Written answers for the lab page, one for each state of the dock. Nothing here is connected to anything.
 * Only src/lab may import this file; a test guards it.
 */
type Step = VetaDelta | { wait: number } | 'hold' | 'break';

const PARAGRAPH =
  'This is a long sample answer. It grows line by line, and the page follows it only while you are at its end. ' +
  'Scroll up and the text stays where you left it.\n\n';

const SCENES = {
  thinking: { ask: 'Show me the thinking state', steps: [{ type: 'state', state: 'thinking' }, 'hold'] },
  working: {
    ask: 'Show me a tool at work',
    steps: [
      { type: 'tool_start', id: 't1', module: 'Plan', tool: 'read open tasks' },
      { wait: 300 },
      { type: 'tool_end', id: 't1', module: 'Plan', ok: true },
      { type: 'tool_start', id: 't2', module: 'School', tool: 'read due dates' },
      'hold',
    ],
  },
  answering: {
    ask: 'Show me an answer that is still running',
    steps: [{ type: 'text', text: 'This sample answer stays open. ' }, { wait: 300 }, { type: 'text', text: 'Press Stop to end it.' }, 'hold'],
  },
  done: {
    ask: 'Show me a finished answer with sources',
    steps: [
      { type: 'tool_start', id: 't1', module: 'Plan', tool: 'read open tasks' },
      { wait: 300 },
      { type: 'tool_end', id: 't1', module: 'Plan', ok: true },
      { type: 'text', text: 'A finished sample answer. Markup stays text: <b>not bold</b>.\n\nEach source opens its place.' },
      { type: 'source', source: { id: 's1', label: 'Engine, Plan', path: '/engine/plan' } },
      { type: 'source', source: { id: 's2', label: 'School', path: '/school' } },
      { type: 'done' },
    ],
  },
  waiting: {
    ask: 'Show me an action that needs my yes',
    steps: [
      { type: 'text', text: 'I prepared this sample. Nothing changes before you confirm.' },
      {
        type: 'action',
        action: {
          confirmId: 'sample-1',
          say: 'Move one sample task to tomorrow',
          changes: ['"Sample task": due date from today to tomorrow', 'Plan: one task fewer today'],
        },
      },
      { type: 'done' },
    ],
  },
  failed: {
    ask: 'Show me an answer that fails',
    steps: [
      { type: 'text', text: 'This sample answer starts, and then' },
      { wait: 300 },
      { type: 'error', code: 'sample_error', say: 'Sample error: the brain stopped answering.' },
    ],
  },
  broken: { ask: 'Show me a link that breaks', steps: [{ type: 'state', state: 'thinking' }, { wait: 300 }, 'break'] },
  long: {
    ask: 'Show me a long answer',
    steps: [
      ...Array.from({ length: 40 }, (_, i) => [{ type: 'text', text: `${i + 1}. ${PARAGRAPH}` } as const, { wait: 150 }]).flat(),
      { type: 'done' },
    ],
  },
} satisfies Record<string, { ask: string; steps: Step[] }>;

export type SceneId = keyof typeof SCENES;
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
export const sceneAsk = (id: SceneId) => SCENES[id].ask;

function pause(ms: number | null, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', end);
      resolve();
    };
    const timer = ms === null ? undefined : setTimeout(end, ms);
    signal.addEventListener('abort', end);
  });
}

export const scriptedClient: VetaClient = {
  feed: 'SAMPLE',
  async *ask(text, _screen, signal) {
    const scene = Object.values(SCENES).find((item) => item.ask === text) ?? SCENES.done;
    for (const step of scene.steps as Step[]) {
      if (step === 'break') throw new Error('sample break');
      if (step === 'hold') await pause(null, signal);
      else if ('wait' in step) await pause(step.wait, signal);
      else yield step;
      if (signal.aborted) return;
    }
  },
  decide: () => Promise.resolve({ ok: true }),
};
