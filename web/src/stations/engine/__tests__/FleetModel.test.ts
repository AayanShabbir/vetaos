import { describe, expect, it } from 'vitest';
import {
  exampleRunRows,
  formatDuration,
  formatUtcStamp,
  githubServiceReading,
  knowledgeServiceReading,
  knowledgeSummary,
  ledgerRunRows,
  ledgerServiceReading,
} from '../fleet/fleetOverview';
import {
  bestOf,
  burnOf,
  leadOf,
  measure,
  rackUnit,
  rankUnits,
  rivalOf,
  sayTime,
  verdictOf,
  type RackUnit,
} from '../fleet/fleetRack';
import { MOST_RUNS_A_DAY, RACK_DAYS, RACK_DAYS_LABEL, RACK_SAMPLE, rackDay } from '../fleet/fleetRackSample';
import { HARNESS_PROVENANCE, unavailableHarnessRecord } from '../../../data/engineProvenance';
import { HARNESS_SPECS } from '../../../data/harnesses';

const unit = (id: string, over: Partial<RackUnit> = {}): RackUnit => ({
  ...rackUnit(HARNESS_PROVENANCE.find((h) => h.id === id)!),
  ...over,
});

describe('Rack model', () => {
  it('has fourteen days for every tool of the roster, and never more runs than the strip can show', () => {
    expect(Object.keys(RACK_SAMPLE).sort()).toEqual(HARNESS_SPECS.map((spec) => spec.id).sort());
    for (const { days } of Object.values(RACK_SAMPLE)) {
      expect(days).toHaveLength(RACK_DAYS);
      for (const day of days) expect((day?.accepted ?? 0) + (day?.returned ?? 0)).toBeLessThanOrEqual(MOST_RUNS_A_DAY);
    }
    expect(`${rackDay(0)} to ${rackDay(RACK_DAYS - 1)}`).toBe('10 Dec to 23 Dec');
    expect(RACK_DAYS_LABEL).toBe('10 to 23 Dec');
  });

  it('says when a limit runs out before it starts again', () => {
    // Half of the limit in two of seven days: the rest lasts two more, three days too few.
    expect(burnOf(50, 100, 2)).toMatchObject({ usedPart: 0.5, shortDays: 3 });
    expect(burnOf(20, 100, 3.5)).toMatchObject({ pacePart: 0.5, shortDays: null });
    expect(burnOf(0, 100, 3)?.shortDays).toBeNull();
    expect(burnOf(50, 100, null)).toMatchObject({ pacePart: null, shortDays: null });
    expect(burnOf(null, 100, 3)).toBeNull();
  });

  it('keeps a missing reading missing, and out of first place', () => {
    const opencode = unit('opencode');
    expect(opencode).toMatchObject({ acceptedPct: null, medianSeconds: null, cost: null, limitLeftPct: null, queue: null, hold: 'Signed out' });
    // The placeholder is still there. The rack must not read it as an empty queue.
    expect(opencode.harness.sampleQueue).toBe(0);
    expect(unit('perplexity').queue).toBe(0);
    const grok = unit('grok');
    const claude = unit('claude');
    expect(rankUnits([grok, claude], 'cost').map((item) => item.id)).toEqual(['claude', 'grok']);
    expect(bestOf(rankUnits([grok], 'cost'), 'cost')).toBeNull();
    expect(bestOf(rankUnits([opencode], 'accepted'), 'accepted')).toBeNull();
    expect(bestOf([], 'accepted')).toBeNull();
  });

  it('puts a tool that cannot take work below every tool that can', () => {
    const cheap = unit('deepseek');
    expect(cheap.hold).toBe('Waits for you');
    expect(rankUnits([cheap, unit('claude')], 'cost').map((item) => item.id)).toEqual(['claude', 'deepseek']);
    expect(rackUnit(unavailableHarnessRecord('Cursor'))).toMatchObject({ hold: 'Not in the roster', queue: null });
  });

  it('calls equal words even, and gives no verdict on too little', () => {
    const a = unit('claude', { acceptedPct: 91.6 });
    const b = unit('codex', { acceptedPct: 92.4 });
    expect(leadOf(measure('accepted'), a, b)).toBe('even');
    expect(leadOf(measure('speed'), a, b)).toBe('a');
    expect(leadOf(measure('cost'), a, unit('grok'))).toBe('unknown');
    expect(verdictOf(a, unit('opencode'))).toBe('Too little is known: 0 of 5 measures');
    expect(verdictOf(a, { ...a, id: 'twin' })).toBe('Level: 0 each of 5');
  });

  it('finds a tool for place B that is not in place A', () => {
    const ranked = rankUnits(HARNESS_PROVENANCE.map(rackUnit), 'accepted');
    expect(rivalOf(ranked, 'claude', null)?.id).toBe('codex');
    expect(rivalOf(ranked, 'codex', null)?.id).toBe('claude');
    expect(rivalOf(ranked, 'codex', 'codex')?.id).toBe('claude');
    expect(rivalOf(ranked, 'codex', 'grok')?.id).toBe('grok');
    expect(rivalOf([ranked[0]!], ranked[0]!.id, null)).toBeNull();
  });

  it('writes times the way the rack reads them', () => {
    expect([sayTime(48), sayTime(80), sayTime(660), sayTime(185)]).toEqual(['48s', '1m 20s', '11m', '3m 05s']);
  });
});

describe('Fleet overview model', () => {
  it('formats UTC stamps and durations honestly', () => {
    expect(formatUtcStamp('2026-12-24T01:05:09.123Z')).toBe('2026-12-24 01:05 UTC');
    expect(formatUtcStamp(null)).toBeNull();
    expect(formatUtcStamp('not a date')).toBeNull();
    expect(formatDuration('2026-12-24T01:00:00Z', '2026-12-24T01:00:24Z')).toBe('24s');
    expect(formatDuration('2026-12-24T01:00:00Z', '2026-12-24T01:01:12Z')).toBe('1m 12s');
    expect(formatDuration('2026-12-24T01:00:00Z', null)).toBe('—');
    expect(formatDuration('2026-12-24T01:00:00Z', '2026-12-24T00:59:00Z')).toBe('—');
  });

  it('maps ledger runs and example runs', () => {
    const rows = ledgerRunRows({
      state: 'live',
      source: 'engine_ledger',
      fetched_at: '2026-12-24T01:05:00Z',
      runs: [
        {
          run_id: 'r2',
          command_id: 'verify',
          state: 'succeeded',
          started_at: '2026-12-24T01:00:00Z',
          ended_at: '2026-12-24T01:00:48Z',
          receipt_ref: 'rcpt-1',
        },
        {
          run_id: 'r1',
          command_id: 'run-checks',
          state: 'failed',
          started_at: '2026-12-24T01:02:00Z',
          ended_at: '2026-12-24T01:02:30Z',
          receipt_ref: null,
        },
      ],
    });
    expect(rows.map((r) => r.key)).toEqual(['r1', 'r2']);
    expect(rows[0]).toMatchObject({ time: '01:02', title: 'run-checks', state: 'failed', tone: 'fail', duration: '30s' });
    expect(rows[1]).toMatchObject({ tone: 'ok', duration: '48s' });
    expect(rows.map((r) => r.seconds)).toEqual([30, 48]);
    expect(exampleRunRows().slice(0, 2).map((r) => r.seconds)).toEqual([24, 72]);
    expect(ledgerRunRows({ state: 'unavailable' })).toEqual([]);
    expect(exampleRunRows()).toHaveLength(8);
    expect(exampleRunRows()[2]).toMatchObject({ title: 'Run checks', tone: 'fail' });
  });

  it('reports each service as up, down or not checked from reader state only', () => {
    expect(knowledgeServiceReading('idle', [], null).word).toBe('Not checked');
    expect(knowledgeServiceReading('unavailable', [], null).word).toBe('Down');
    expect(knowledgeServiceReading('denied', [], null).word).toBe('Denied');
    const live = knowledgeServiceReading(
      'live',
      [
        { workspace_id: 'w1', name: 'One', status: 'open' },
        { workspace_id: 'w2', name: 'Two', status: 'closed' },
      ],
      '2026-12-24T01:05:00Z',
    );
    expect(live).toMatchObject({ word: 'Up', tone: 'ok' });
    expect(live.detail).toContain('2 workspaces · 1 open');
    expect(knowledgeSummary('idle', [], null)).toMatchObject({ has: false, stamp: null, workspaces: null });

    expect(ledgerServiceReading('idle', null).word).toBe('Not checked');
    expect(ledgerServiceReading('unavailable', null).word).toBe('Down');
    const ledger = ledgerServiceReading('live', {
      state: 'live',
      source: 'engine_ledger',
      fetched_at: '2026-12-24T01:05:00Z',
      runs: [
        { run_id: 'r1', command_id: 'c1', state: 'running', started_at: '2026-12-24T01:05:00Z', ended_at: null, receipt_ref: null },
        { run_id: 'r2', command_id: 'c2', state: 'queued', started_at: '2026-12-24T01:05:00Z', ended_at: null, receipt_ref: null },
      ],
    });
    expect(ledger.word).toBe('Up');
    expect(ledger.detail).toContain('2 runs · 1 active · 1 queued');

    expect(githubServiceReading({ source: 'sample', pulls: [] }).word).toBe('Not checked');
    expect(githubServiceReading({ source: 'denied', pulls: [], reason: 'nope' })).toMatchObject({ word: 'Denied', detail: 'nope' });
    expect(githubServiceReading({ source: 'unavailable', pulls: [], reason: 'Reading GitHub…' }).word).toBe('Checking');
    expect(githubServiceReading({ source: 'unavailable', pulls: [], reason: 'GitHub could not be read.' }).word).toBe('Down');
    expect(githubServiceReading({ source: 'live', pulls: [1, 2], fetchedAt: '2026-12-24T01:05:00Z' })).toMatchObject({ word: 'Up', tone: 'ok' });
  });
});
