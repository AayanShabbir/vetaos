import { useMemo, type ComponentProps, type ReactNode } from 'react';
import { HeadingParts, PageHeading, type DiagnosticSource, type Tone } from '../components/kit/kit';
import { useLedger } from '../ledger/ledgerStore';
import { EngineTabIcon, useClock } from './EngineChrome';
import styles from './EngineChrome.module.css';
import { formatLedgerFooter } from './ledgerStatusLine';
import { SEARCH_KEY } from './searchKey';
import { useStation } from './useStation';

type Props = Omit<ComponentProps<typeof PageHeading>, 'sources' | 'icon'> & {
  sources?: readonly DiagnosticSource[];
};

/** What every Engine tab's heading has: the tab's icon, the search key, and the Engine ledger as the last source. */
export function EngineHeadingParts({ children }: { children: ReactNode }) {
  const { activeEngineTab } = useStation();
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  // Only the age of a read counts on.
  const now = useClock(ledgerReadStatus === 'live' || ledgerReadStatus === 'cached');

  const tone: Tone =
    ledgerReadStatus === 'live'
      ? 'ok'
      : ledgerReadStatus === 'idle' || ledgerReadStatus === 'loading'
        ? 'idle'
        : // Broken but safe: no run and no data is in danger, so it waits and is not red.
          'wait';

  const state = formatLedgerFooter(ledgerReadStatus, ledgerResult, now);
  const parts = useMemo(
    () => ({
      icon: <HeadingIcon tab={activeEngineTab} />,
      hint: (
        <span className={styles.searchHint} data-testid="search-key">
          Search <kbd>{SEARCH_KEY}</kbd>
        </span>
      ),
      source: {
        id: 'ledger',
        name: 'Engine ledger',
        tone,
        state,
        testId: 'status-ledger',
        dataState: ledgerReadStatus,
        reread: () => void refreshLedger(),
      },
    }),
    [activeEngineTab, ledgerReadStatus, refreshLedger, state, tone],
  );
  return <HeadingParts value={parts}>{children}</HeadingParts>;
}

/** Every Engine tab's heading. */
export function EnginePageHeading({ sources = [], ...rest }: Props) {
  return (
    <EngineHeadingParts>
      <PageHeading {...rest} sources={sources} />
    </EngineHeadingParts>
  );
}

function HeadingIcon({ tab }: { tab: Parameters<typeof EngineTabIcon>[0]['tab'] }) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', width: 16, height: 16, fill: 'none', stroke: 'currentcolor', strokeWidth: 1.5 }}>
      <EngineTabIcon tab={tab} />
    </span>
  );
}
