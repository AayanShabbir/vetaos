import { useEffect, useState, type ComponentProps } from 'react';
import { PageHeading, type DiagnosticSource, type Tone } from '../components/kit/kit';
import { useLedger } from '../ledger/ledgerStore';
import { EngineTabIcon } from './EngineChrome';
import styles from './EngineChrome.module.css';
import { formatLedgerFooter } from './ledgerStatusLine';
import { SEARCH_KEY } from './searchKey';
import { useStation } from './useStation';

type Props = Omit<ComponentProps<typeof PageHeading>, 'sources' | 'icon'> & {
  sources?: readonly DiagnosticSource[];
};

/** Every Engine tab's heading. The Engine ledger is always one of its sources. */
export function EnginePageHeading({ sources = [], actions, ...rest }: Props) {
  const { activeEngineTab } = useStation();
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const tone: Tone =
    ledgerReadStatus === 'live'
      ? 'ok'
      : ledgerReadStatus === 'cached'
        ? 'wait'
        : ledgerReadStatus === 'unavailable' || ledgerReadStatus === 'denied'
          ? 'fail'
          : 'idle';

  const ledger: DiagnosticSource = {
    id: 'ledger',
    name: 'Engine ledger',
    tone,
    state: formatLedgerFooter(ledgerReadStatus, ledgerResult, now),
    testId: 'status-ledger',
    dataState: ledgerReadStatus,
    reread: () => void refreshLedger(),
  };

  return (
    <PageHeading
      {...rest}
      icon={<HeadingIcon tab={activeEngineTab} />}
      sources={[...sources, ledger]}
      actions={
        <>
          <span className={styles.searchHint} data-testid="search-key">
            Search <kbd>{SEARCH_KEY}</kbd>
          </span>
          {actions}
        </>
      }
    />
  );
}

function HeadingIcon({ tab }: { tab: Parameters<typeof EngineTabIcon>[0]['tab'] }) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', width: 16, height: 16, fill: 'none', stroke: 'currentcolor', strokeWidth: 1.5 }}>
      <EngineTabIcon tab={tab} />
    </span>
  );
}
