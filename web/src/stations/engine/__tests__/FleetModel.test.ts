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
