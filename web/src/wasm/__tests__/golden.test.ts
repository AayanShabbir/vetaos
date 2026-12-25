import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RequestEvent, RequestRow, RequestRun } from '../../requests/requestContract';
import type { Autopsy, BlastInput, ChangeFacts, ForecastInput, PathTask } from '../types';
import { localClient, valueOf } from './local';

const CRATE = join(process.cwd(), '../rust/veta-analyze/tests');

type Case = { name: string; command: string; input: Record<string, unknown>; output: unknown };
const cases: Case[] = readdirSync(join(CRATE, 'golden')).map((file) => ({
  name: file.replace('.json', ''),
  ...(JSON.parse(readFileSync(join(CRATE, 'golden', file), 'utf8')) as Omit<Case, 'name'>),
}));

const { client } = localClient();

async function answer({ command, input }: Case): Promise<unknown> {
  if (command === 'critical-path') return valueOf(client.criticalPath(input.tasks as PathTask[]));
  if (command === 'forecast') return valueOf(client.forecast(input as unknown as ForecastInput));
  if (command === 'risk') return valueOf(client.risk(input as unknown as ChangeFacts));
  if (command === 'blast') return valueOf(client.blast(input as unknown as BlastInput));
  const held = client.holdEvents();
  try {
    await valueOf(held.add(input.events as RequestEvent[]));
    if (command === 'since') {
      return await valueOf(
        held.since(input.last_seen as string, input.requests as RequestRow[] | undefined),
      );
    }
    if (command === 'waterfall')
      return await valueOf(held.waterfall(input as { width: number; lanes?: string[] }));
    const run = input.run as RequestRun & { request_state?: RequestRow['state'] };
    return await valueOf(
      held.autopsy(run, run.request_state ? { state: run.request_state } : null),
    );
  } finally {
    held.close();
  }
}

/** The answers that were checked by hand for the crate, given by the committed module through the whole path. */
describe('the module gives the answers of the crate', () => {
  // The app has no use for the cost command yet.
  const used = cases.filter((item) => item.command !== 'cost-per-accepted');

  it('has a case for every command', () => {
    expect(new Set(used.map((item) => item.command))).toEqual(
      new Set(['autopsy', 'critical-path', 'forecast', 'since', 'risk', 'blast', 'waterfall']),
    );
  });

  it.each(used)('$name', async (item) => {
    expect(await answer(item)).toEqual(item.output);
  });

  it('makes the same fingerprints', async () => {
    const want = readFileSync(join(CRATE, 'fingerprints.txt'), 'utf8').trimEnd().split('\n');
    const autopsies = cases
      .filter((item) => item.command === 'autopsy')
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    const keys = [];
    for (const item of autopsies) {
      const key = await valueOf(client.fingerprint(item.output as Autopsy));
      keys.push(`${item.name} ${JSON.stringify(key)}`);
    }
    expect(keys).toEqual(want);
  });
});
