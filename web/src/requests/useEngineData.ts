import { useEffect, useState } from 'react';
import { createRequestAdapter, REQUEST_MAX_AGE_MS, type RequestRead, type Snapshot } from './requestAdapter';

type Adapter = ReturnType<typeof createRequestAdapter>;

/** One Engine read on mount, in the desktop app only. `desktop` is false where there is no bridge. */
export function useEngineData<T>(pick: (adapter: Adapter) => Promise<RequestRead<T>>) {
  const [adapter] = useState(() => {
    const bridge = window.vetaosDesktop?.dispatch;
    return bridge
      ? createRequestAdapter(bridge, { now: Date.now, maxAgeMs: REQUEST_MAX_AGE_MS, retryMs: 2000 })
      : null;
  });
  const [read, setRead] = useState<RequestRead<T> | null>(null);
  useEffect(() => {
    if (adapter) void pick(adapter).then(setRead);
  }, [adapter, pick]);
  return { desktop: adapter !== null, read };
}

/** The newest data there is. A copy kept through a failed read comes back marked old. */
export function latest<T>(read: RequestRead<T> | null): Snapshot<T> | null {
  if (!read) return null;
  if (read.state === 'live' || read.state === 'old') return read;
  return 'last' in read ? read.last : null;
}

/** Why there is no data to show. */
export function noDataReason(read: RequestRead<unknown> | null): string {
  if (!read) return 'Reading the Engine.';
  if (read.state === 'unreachable') return read.message;
  if (read.state === 'denied') return 'Access denied.';
  return 'The Engine is not available.';
}
