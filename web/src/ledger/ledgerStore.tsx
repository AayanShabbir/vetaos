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
}

const DEFAULT_POLICY: LedgerReadPolicy = { now: () => Date.now(), maxAgeMs: 60_000 };
const NO_PROVIDER: LedgerContextValue = {
  ledgerReadStatus: 'unavailable',
  ledgerResult: null,
  refreshLedger: async () => {},
};
const LedgerContext = createContext<LedgerContextValue | null>(null);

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
  const readGenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      readGenRef.current += 1;
    };
  }, []);

  const refreshLedger = useCallback(async () => {
    const gen = ++readGenRef.current;
    setLedgerReadStatus('loading');
    const result = await readLedgerRuns(transport, policy);
    if (!mountedRef.current || gen !== readGenRef.current) return;
    setLedgerResult(result);
    setLedgerReadStatus(result.state);
  }, [transport, policy]);

  const value = useMemo<LedgerContextValue>(
    () => ({ ledgerReadStatus, ledgerResult, refreshLedger }),
    [ledgerReadStatus, ledgerResult, refreshLedger],
  );

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedger(): LedgerContextValue {
  // Standalone shells (tests) without a provider stay honest: no live source, no reads.
  return useContext(LedgerContext) ?? NO_PROVIDER;
}
