import { createEngine, type Ask } from './engine';

export type { Ask, ModuleName, Question, Reply } from './engine';

const answer = createEngine(async (url) => {
  const reply = await fetch(url).catch(() => null);
  if (!reply) throw new Error('The module could not be loaded.');
  if (!reply.ok) throw new Error(`The module could not be loaded: HTTP ${reply.status}.`);
  return reply.arrayBuffer();
});

self.onmessage = async ({ data }: MessageEvent<Ask>) => self.postMessage(await answer(data));
