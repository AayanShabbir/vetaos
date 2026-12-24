import { describe, expect, it } from 'vitest';
import {
  HARNESS_PROVENANCE,
  UNAVAILABLE_ID_PREFIX,
  harnessRecords,
  liveHarnessNamesOf,
} from '../engineProvenance';
import { resolveHarness } from '../engineMapStore';
import { HARNESS_SPECS, UNAVAILABLE_HARNESS_LABEL } from '../harnesses';
import { HARNESS_MAPPED_COUNT, HARNESS_TOTAL_COUNT } from '../engineProvenance';

// Recorded incoming payload: one live task still attributed to the retired Cursor harness.
const RECORDED_PAYLOAD = [
  { task_id: 'live-7731', workspace_id: 'ws-live', harness: 'Cursor', status: 'running' },
  { task_id: 'live-7732', workspace_id: 'ws-live', harness: 'Claude', status: 'idle' },
];

describe('harness counts derive from the roster (G4)', () => {
  it('fixture totals are 9 total, 6 mapped, 3 unmapped, 2 brand, and Map local is 1', () => {
    expect(HARNESS_PROVENANCE).toHaveLength(9);
    expect(HARNESS_SPECS).toHaveLength(9);
    expect(HARNESS_PROVENANCE.filter((h) => h.mapped)).toHaveLength(6);
    expect(HARNESS_PROVENANCE.filter((h) => !h.mapped)).toHaveLength(3);
    expect(HARNESS_PROVENANCE.filter((h) => h.brandSvg)).toHaveLength(2);
    expect(HARNESS_PROVENANCE.filter((h) => h.cluster === 'local')).toHaveLength(1);
  });

  it('roster counts come from the roster, not a hardcoded 10', () => {
    expect(HARNESS_TOTAL_COUNT).toBe(9);
    expect(HARNESS_MAPPED_COUNT).toBe(6);
  });
});

describe('Unavailable harness from a recorded payload (G5 data)', () => {
  it('extracts the live harness names, de-duplicated, from the payload', () => {
    expect(liveHarnessNamesOf(RECORDED_PAYLOAD)).toEqual(['Cursor', 'Claude']);
  });

  it('adds one unavailable record for Cursor and no record for a roster harness', () => {
    const records = harnessRecords(['Cursor', 'Claude', 'Cursor']);
    expect(records).toHaveLength(10);
    const unavailable = records.filter((r) => r.id.startsWith(UNAVAILABLE_ID_PREFIX));
    expect(unavailable.map((r) => r.id)).toEqual([`${UNAVAILABLE_ID_PREFIX}Cursor`]);
    expect(unavailable[0]).toMatchObject({ name: UNAVAILABLE_HARNESS_LABEL, mapped: false, brandSvg: null, cluster: 'unavailable' });
  });

  it('resolves the unavailable id to its own record, never to the Claude fallback', () => {
    const resolved = resolveHarness(`${UNAVAILABLE_ID_PREFIX}Cursor`, {});
    expect(resolved.id).toBe(`${UNAVAILABLE_ID_PREFIX}Cursor`);
    expect(resolved.name).toBe(UNAVAILABLE_HARNESS_LABEL);
    expect(resolved.name).not.toBe('Claude');
    expect(resolved.sampleTask).toBe('—');
  });

  it('resolves an unknown id to the unavailable record, never to the Claude fallback', () => {
    const resolved = resolveHarness('never-known-id', {});
    expect(resolved.id).toBe('never-known-id');
    expect(resolved.name).toBe(UNAVAILABLE_HARNESS_LABEL);
    expect(resolved.cluster).toBe('unavailable');
    expect(resolved.name).not.toBe('Claude');
    expect(HARNESS_SPECS.find((item) => item.id === resolved.id)).toBeUndefined();
  });

  it('never relabels the live record: the raw name stays in the id', () => {
    const before = JSON.stringify(RECORDED_PAYLOAD);
    harnessRecords(liveHarnessNamesOf(RECORDED_PAYLOAD));
    expect(JSON.stringify(RECORDED_PAYLOAD)).toBe(before);
    expect(RECORDED_PAYLOAD[0]!.harness).toBe('Cursor');
  });
});
