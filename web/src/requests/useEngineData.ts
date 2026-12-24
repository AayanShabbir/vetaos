import { useEffect, useState } from 'react';
import { createRequestAdapter, type RequestRead } from './requestAdapter';

type Adapter = ReturnType<typeof createRequestAdapter>;

/** One Engine read on mount, in the desktop app only. `desktop` is false where there is no bridge. */
export function useEngineData<T>(pick: (adapter: Adapter) => Promise<RequestRead<T>>) {
  const [adapter] = useState(() => {
    const bridge = window.vetaosDesktop?.dispatch;
    return bridge
      ? createRequestAdapter(bridge, { now: Date.now, maxAgeMs: 30_000, retryMs: 2000 })
      : null;
  });
  const [read, setRead] = useState<RequestRead<T> | null>(null);
  useEffect(() => {
    if (adapter) void pick(adapter).then(setRead);
  }, [adapter, pick]);
  return { desktop: adapter !== null, read };
}

/** Why there is no data to show. */
export function noDataReason(read: RequestRead<unknown> | null): string {
  if (!read) return 'Reading the Engine.';
  if (read.state === 'unreachable') return read.message;
  if (read.state === 'denied') return 'Access denied.';
  return 'The Engine is not available.';
}
