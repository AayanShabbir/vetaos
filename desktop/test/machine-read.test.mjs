import assert from 'node:assert/strict';
import test from 'node:test';

import { createMachineReadService } from '../src/machineReadService.mjs';

const TRUSTED_ORIGIN = 'http://127.0.0.1:4173';
const FIXED_NOW = Date.parse('2026-12-23T12:00:00.000Z');

function fakeOs(overrides = {}) {
  return {
    hostname: () => 'test-host',
    type: () => 'Darwin',
    release: () => '25.0.0',
    cpus: () => [{ model: 'Test CPU' }],
    totalmem: () => 16 * 1024 ** 3,
    uptime: () => 9876.9,
    ...overrides,
  };
}

function serviceFor(machineOs = fakeOs()) {
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createMachineReadService({
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now: () => FIXED_NOW,
    machineOs,
  });
  return { service, trustedFrame };
}

test('trusted frame reads this Mac status from os only, with no used RAM or GPU fields', () => {
  const { service, trustedFrame } = serviceFor();
  const result = service.handleInvoke({ senderFrame: trustedFrame });
  assert.deepEqual(result, {
    reachable: true,
    checkedAt: '2026-12-23T12:00:00.000Z',
    host: 'test-host',
    os: { name: 'Darwin', release: '25.0.0' },
    cpu: 'Test CPU',
    ramTotalGB: 16,
    uptimeSeconds: 9876,
  });
  assert.deepEqual(Object.keys(result).sort(), [
    'checkedAt',
    'cpu',
    'host',
    'os',
    'ramTotalGB',
    'reachable',
    'uptimeSeconds',
  ]);
});

test('untrusted sender and arguments are refused', () => {
  const { service, trustedFrame } = serviceFor();
  assert.throws(
    () => service.handleInvoke({ senderFrame: { url: 'http://127.0.0.1:9999/' } }),
    /DENIED:untrusted-sender/,
  );
  assert.throws(() => service.handleInvoke(null), /DENIED:untrusted-sender/);
  assert.throws(
    () => service.handleInvoke({ senderFrame: trustedFrame }, { anything: true }),
    /DENIED:malformed-request/,
  );
});

test('missing CPU model stays null', () => {
  const { service, trustedFrame } = serviceFor(fakeOs({ cpus: () => [] }));
  assert.equal(service.handleInvoke({ senderFrame: trustedFrame }).cpu, null);
});
