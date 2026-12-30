import os from 'node:os';

export const MACHINE_READ_CHANNEL = 'vetaos:machine-read';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);
const GIB = 1024 ** 3;

// Read-only status of this Mac, from Node's os module only. No used RAM, GPU or VRAM:
// macOS free memory from Node is misleading, so absent stays absent.
export function createMachineReadService({
  trustedOrigin,
  getTrustedFrame,
  now = Date.now,
  machineOs = os,
} = {}) {
  if (typeof trustedOrigin !== 'string') throw new TypeError('trustedOrigin is required');
  let parsedOrigin;
  try {
    parsedOrigin = new URL(trustedOrigin);
  } catch {
    throw new TypeError('trustedOrigin must be a valid URL');
  }
  if (parsedOrigin.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsedOrigin.hostname.toLowerCase())) {
    throw new Error('trustedOrigin must be a loopback http origin');
  }
  if (typeof getTrustedFrame !== 'function') throw new TypeError('getTrustedFrame is required');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const expectedOrigin = parsedOrigin.origin;

  const handleInvoke = (event, ...args) => {
    const frame = event && typeof event === 'object' ? event.senderFrame : null;
    const trustedFrame = getTrustedFrame();
    if (!frame || !trustedFrame || frame !== trustedFrame) {
      throw new Error('DENIED:untrusted-sender');
    }
    let sameOrigin = false;
    try {
      sameOrigin = new URL(frame.url).origin === expectedOrigin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) throw new Error('DENIED:untrusted-sender');
    if (args.length !== 0) throw new Error('DENIED:malformed-request');

    const cpus = machineOs.cpus();
    const first = Array.isArray(cpus) ? cpus[0] : undefined;
    const model = first && typeof first.model === 'string' ? first.model.trim() : '';
    return {
      reachable: true,
      checkedAt: new Date(now()).toISOString(),
      host: machineOs.hostname(),
      os: { name: machineOs.type(), release: machineOs.release() },
      cpu: model === '' ? null : model,
      ramTotalGB: machineOs.totalmem() / GIB,
      uptimeSeconds: Math.floor(machineOs.uptime()),
    };
  };

  return { handleInvoke };
}
