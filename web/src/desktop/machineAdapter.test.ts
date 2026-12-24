import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDesktopMachine } from './bridge';

const SNAPSHOT = {
  reachable: true,
  checkedAt: '2026-12-23T12:00:00.000Z',
  host: 'test-host',
  os: { name: 'Darwin', release: '25.0.0' },
  cpu: 'Test CPU',
  ramTotalGB: 16,
  uptimeSeconds: 4321,
};

afterEach(() => {
  delete window.vetaosDesktop;
});

describe('desktop machine adapter', () => {
  it('returns not available with no values in a plain browser', async () => {
    await expect(readDesktopMachine()).resolves.toEqual({ state: 'not-available' });
  });

  it('parses the bridge snapshot and refuses extra keys or a bad shape', async () => {
    const machine = vi.fn(async (): Promise<unknown> => SNAPSHOT);
    window.vetaosDesktop = { listWorkspaces: vi.fn(), machine };
    await expect(readDesktopMachine()).resolves.toEqual({ state: 'live', machine: SNAPSHOT });
    expect(machine).toHaveBeenCalledWith();

    machine.mockResolvedValueOnce({ ...SNAPSHOT, ramUsedGB: 8 });
    await expect(readDesktopMachine()).resolves.toEqual({ state: 'unavailable' });

    machine.mockResolvedValueOnce({ ...SNAPSHOT, reachable: false });
    await expect(readDesktopMachine()).resolves.toEqual({ state: 'unavailable' });

    machine.mockRejectedValueOnce(new Error('DENIED:untrusted-sender'));
    await expect(readDesktopMachine()).resolves.toEqual({ state: 'unavailable' });
  });
});
