import type { ComponentProps } from 'react';
import { useNow } from '../../../components/deck/hooks';
import { PageHeading, type DiagnosticSource, type Tone } from '../../../components/kit/kit';
import { useLedger, type LedgerReadStatus } from '../../../ledger/ledgerStore';
import { EngineTabIcon } from '../../../shell/EngineChrome';
import chrome from '../../../shell/EngineChrome.module.css';
import { formatLedgerFooter } from '../../../shell/ledgerStatusLine';
import { SEARCH_KEY } from '../../../shell/searchKey';

const TONE: Record<LedgerReadStatus, Tone> = {
  live: 'ok',
  cached: 'wait',
  unavailable: 'fail',
  denied: 'fail',
  idle: 'idle',
  loading: 'idle',
};

/**
 * The Engine heading on the one clock that every Truth badge already uses. EnginePageHeading starts a
 * second clock of its own; when it reads `useNow` too, this file can go.
 */
export function ApprovalHeading({ sources, actions, ...rest }: Omit<ComponentProps<typeof PageHeading>, 'icon'>) {
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const now = useNow();
  const ledger: DiagnosticSource = {
    id: 'ledger',
    name: 'Engine ledger',
    tone: TONE[ledgerReadStatus],
    state: formatLedgerFooter(ledgerReadStatus, ledgerResult, new Date(now)),
    testId: 'status-ledger',
    dataState: ledgerReadStatus,
    reread: () => void refreshLedger(),
  };
  return (
    <PageHeading
      {...rest}
      icon={
        <span
          aria-hidden="true"
          style={{ display: 'inline-flex', width: 16, height: 16, fill: 'none', stroke: 'currentcolor', strokeWidth: 1.5 }}
        >
          <EngineTabIcon tab="approval" />
        </span>
      }
      sources={[...sources, ledger]}
      actions={
        <>
          <span className={chrome.searchHint} data-testid="search-key">
            Search <kbd>{SEARCH_KEY}</kbd>
          </span>
          {actions}
        </>
      }
    />
  );
}
