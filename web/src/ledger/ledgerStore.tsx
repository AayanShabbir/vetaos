import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LedgerReadResult } from './ledgerContract';
import {
  readLedgerRuns,
  unavailableLedgerTransport,
  type LedgerReadPolicy,
  type LedgerTransport,
} from './ledgerReader';

export type LedgerReadStatus = 'idle' | 'loading' | 'live' | 'cached' | 'unavailable' | 'denied';

export interface LedgerContextValue {
  ledgerReadStatus: LedgerReadStatus;
  ledgerResult: LedgerReadResult | null;
  refreshLedger: () => Promise<void>;
  now: () => number;
  maxAgeMs: number;
}

const DEFAULT_POLICY: LedgerReadPolicy = { now: () => Date.now(), maxAgeMs: 60_000 };
const NO_PROVIDER: LedgerContextValue = {
  ledgerReadStatus: 'unavailable',
  ledgerResult: null,
  refreshLedger: async () => {},
  now: () => Date.now(),
  maxAgeMs: 60_000,
};
const LedgerContext = createContext<LedgerContextValue | null>(null);

function policyNow(policy: LedgerReadPolicy): number | null {
  try {
    const value = policy.now();
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export function LedgerProvider({
  children,
  transport = unavailableLedgerTransport,
  policy = DEFAULT_POLICY,
}: {
  children: ReactNode;
  transport?: LedgerTransport;
  policy?: LedgerReadPolicy;
}) {
  const [ledgerReadStatus, setLedgerReadStatus] = useState<LedgerReadStatus>('idle');
  const [ledgerResult, setLedgerResult] = useState<LedgerReadResult | null>(null);
  const [freshnessTick, setFreshnessTick] = useState(0);
  const readGenRef = useRef(0);
  const mountedRef = useRef(true);

  const nowMs = policyNow(policy);
  const fetchedMs =
    ledgerResult !== null && (ledgerResult.state === 'live' || ledgerResult.state === 'cached')
      ? Date.parse(ledgerResult.fetched_at)
      : Number.NaN;
  const stale =
    ledgerResult !== null &&
    ledgerResult.state === 'live' &&
    nowMs !== null &&
    typeof policy.maxAgeMs === 'number' &&
    Number.isFinite(policy.maxAgeMs) &&
    policy.maxAgeMs >= 0 &&
    Number.isFinite(fetchedMs) &&
    nowMs - fetchedMs > policy.maxAgeMs;
  const effectiveResult = useMemo(
    () =>
      stale && ledgerResult !== null ? { ...ledgerResult, state: 'cached' as const } : ledgerResult,
    [stale, ledgerResult],
  );
  const effectiveStatus: LedgerReadStatus =
    ledgerReadStatus === 'live' && effectiveResult?.state === 'cached'
      ? 'cached'
      : ledgerReadStatus;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      readGenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (stale || ledgerResult === null || ledgerResult.state !== 'live') return;
    const current = policyNow(policy);
    if (
      current === null ||
      typeof policy.maxAgeMs !== 'number' ||
      !Number.isFinite(policy.maxAgeMs) ||
      policy.maxAgeMs < 0
    ) {
      return;
    }
    const fetched = Date.parse(ledgerResult.fetched_at);
    if (!Number.isFinite(fetched)) return;
    const remaining = policy.maxAgeMs - (current - fetched);
    // Overdue before this effect ran: a zero-delay tick still forces the Cached render.
    // Each tick re-arms from wall time, since timer time can outrun an injected or skewed clock.
    const id = setTimeout(() => setFreshnessTick((tick) => tick + 1), Math.max(0, remaining + 1));
    return () => clearTimeout(id);
  }, [freshnessTick, ledgerResult, policy, stale]);

  const refreshLedger = useCallback(async () => {
    const gen = ++readGenRef.current;
    setLedgerReadStatus('loading');
    const result = await readLedgerRuns(transport, policy);
    if (!mountedRef.current || gen !== readGenRef.current) return;
    setLedgerResult(result);
    setLedgerReadStatus(result.state);
  }, [transport, policy]);

  const now = useCallback(() => policyNow(policy) ?? Date.now(), [policy]);

  const value = useMemo<LedgerContextValue>(
    () => ({
      ledgerReadStatus: effectiveStatus,
      ledgerResult: effectiveResult,
      refreshLedger,
      now,
      maxAgeMs: policy.maxAgeMs,
    }),
    [effectiveStatus, effectiveResult, refreshLedger, now, policy.maxAgeMs],
  );

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedger(): LedgerContextValue {
  // Standalone shells (tests) without a provider stay honest: no live source, no reads.
  return useContext(LedgerContext) ?? NO_PROVIDER;
}
