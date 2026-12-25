import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type ClientOptions, type WorkerLike } from '../client';
import { createEngine, type Ask, type Reply } from '../engine';

export const fromDisk = async (url: string) =>
  readFileSync(join(process.cwd(), 'public', url.replace(/\?.*$/, ''))) as BufferSource;

/** A worker that runs the real modules in this thread. `asked` keeps what crossed to it. */
export function localWorker(load = fromDisk) {
  const engine = createEngine(load);
  const asked: Ask[] = [];
  const worker: WorkerLike & { ended: boolean } = {
    ended: false,
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminate() {
      worker.ended = true;
    },
    postMessage(message: Ask) {
      asked.push(message);
      void engine(message).then((data: Reply) => {
        if (!worker.ended) worker.onmessage?.({ data } as MessageEvent<Reply>);
      });
    },
  };
  return { worker, asked };
}

export function localClient(options: ClientOptions = {}) {
  const { worker, asked } = localWorker();
  return { client: createClient({ connect: () => worker, ...options }), asked };
}

/** The value, or a failed test that says why there is none. */
export async function valueOf<T>(
  answer: Promise<{ state: 'ok'; value: T } | { state: string; reason: string }>,
): Promise<T> {
  const given = await answer;
  if ('value' in given) return given.value;
  throw new Error(`${given.state}: ${given.reason}`);
}
