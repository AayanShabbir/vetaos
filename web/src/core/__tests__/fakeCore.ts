import type { CoreAnswer, CoreBridge, CoreLink, CoreReads, CoreWrites, Frame, Snapshot, Topic } from '../contract';

type Reads = { [K in keyof CoreReads]?: (args: CoreReads[K][0]) => CoreAnswer<CoreReads[K][1]> | Promise<CoreAnswer<CoreReads[K][1]>> };
type Writes = { [K in keyof CoreWrites]?: (args: CoreWrites[K][0]) => CoreAnswer<CoreWrites[K][1]> | Promise<CoreAnswer<CoreWrites[K][1]>> };

export const AT = '2026-12-25T10:00:00Z';
export const good = <T>(value: T): CoreAnswer<T> => ({ ok: true, value });
export const bad = (code: string, say = 'It did not work.'): CoreAnswer<never> => ({ ok: false, problem: { code, say, retry_after_s: null } });
export const snapshot = (topic: Topic, seq: number, items: Snapshot['items'], state: Snapshot['state'] = 'live'): Snapshot =>
  ({ v: 1, topic, seq, at: AT, source: 'engine', items, state, as_of: AT });
export const frame = (topic: Topic, seq: number, body: Frame['body']): Frame => ({ v: 1, topic, seq, at: AT, source: 'engine', body });

/** A gateway for tests. Put it at `window.vetaosDesktop.core`; what is not given answers `not_set_up`. */
export function fakeCore(reads: Reads = {}, writes: Writes = {}, first: CoreLink['state'] = 'up') {
  const frames = new Set<(frame: Frame) => void>();
  const links = new Set<(link: CoreLink) => void>();
  const calls: [string, unknown][] = [];
  let link: CoreLink = { state: first, say: null, since: AT };
  const answer = async (table: object, name: string, args: unknown) => {
    calls.push([name, args]);
    const run = (table as Record<string, ((args: unknown) => unknown) | undefined>)[name];
    return (run ? await run(args) : bad('not_set_up', 'This part is not set up.')) as never;
  };
  const bridge: CoreBridge = {
    read: (name, args) => answer(reads, name, args),
    write: (name, args) => answer(writes, name, args),
    onFrame: (listener) => (frames.add(listener), () => void frames.delete(listener)),
    onLink: (listener) => (links.add(listener), () => void links.delete(listener)),
    link: async () => link,
  };
  return {
    bridge,
    calls,
    send: (...list: Frame[]) => list.forEach((one) => frames.forEach((tell) => tell(one))),
    setLink: (state: CoreLink['state'], say: string | null = null) => {
      link = { state, say, since: AT };
      links.forEach((tell) => tell(link));
    },
  };
}
