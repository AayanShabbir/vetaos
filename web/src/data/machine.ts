export type MachineStatus = {
  reachable: true;
  checkedAt: string;
  host: string;
  os: { name: string; release: string };
  cpu: string | null;
  ramTotalGB: number;
  uptimeSeconds: number;
};

export type MachineReadResult =
  | { state: 'live'; machine: MachineStatus }
  | { state: 'not-available' }
  | { state: 'unavailable' };

const UTC_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const UNAVAILABLE: MachineReadResult = Object.freeze({ state: 'unavailable' });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const names = Object.keys(value);
  return names.length === allowed.length && allowed.every((key) => names.includes(key));
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIsoInstant(value: unknown): value is string {
  return typeof value === 'string' && UTC_INSTANT_RE.test(value) && !Number.isNaN(Date.parse(value));
}

// Any deviation rejects the whole snapshot: absent values stay absent, never invented.
export function parseMachineReadResult(raw: unknown): MachineReadResult {
  if (!isRecord(raw)) return UNAVAILABLE;
  if (
    !hasExactKeys(raw, [
      'reachable',
      'checkedAt',
      'host',
      'os',
      'cpu',
      'ramTotalGB',
      'uptimeSeconds',
    ])
  ) {
    return UNAVAILABLE;
  }
  if (raw.reachable !== true) return UNAVAILABLE;
  if (!isValidIsoInstant(raw.checkedAt)) return UNAVAILABLE;
  if (!isNonBlankString(raw.host)) return UNAVAILABLE;
  if (!isRecord(raw.os) || !hasExactKeys(raw.os, ['name', 'release'])) return UNAVAILABLE;
  if (!isNonBlankString(raw.os.name) || !isNonBlankString(raw.os.release)) return UNAVAILABLE;
  if (raw.cpu !== null && !isNonBlankString(raw.cpu)) return UNAVAILABLE;
  if (typeof raw.ramTotalGB !== 'number' || !Number.isFinite(raw.ramTotalGB) || raw.ramTotalGB < 0) {
    return UNAVAILABLE;
  }
  const uptimeSeconds = raw.uptimeSeconds;
  if (typeof uptimeSeconds !== 'number' || !Number.isInteger(uptimeSeconds) || uptimeSeconds < 0) {
    return UNAVAILABLE;
  }
  return {
    state: 'live',
    machine: {
      reachable: true,
      checkedAt: raw.checkedAt,
      host: raw.host,
      os: { name: raw.os.name, release: raw.os.release },
      cpu: raw.cpu,
      ramTotalGB: raw.ramTotalGB,
      uptimeSeconds,
    },
  };
}
