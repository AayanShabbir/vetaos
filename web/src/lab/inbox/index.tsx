import { useSearchParams } from 'react-router-dom';
import { Segments } from '../../components/kit/kit';
import { DomainsProvider } from '../../data/domainsStore';
import { EngineProvider } from '../../data/engineStore';
import { desktopLedgerTransport } from '../../desktop/bridge';
import { LedgerProvider } from '../../ledger/ledgerStore';
import { StationProvider } from '../../shell/useStation';
import type { Inbox } from '../../stations/inbox/asks';
import { InboxView, InboxStation } from '../../stations/inbox/InboxStation';
import { useGo } from '../../stations/inbox/useGo';
import { useInbox } from '../../stations/inbox/useInbox';
import styles from './lab.module.css';

const STATES = [
  { value: 'now', label: 'Now' },
  { value: 'empty', label: 'Empty' },
  { value: 'unknown', label: 'Not known' },
] as const;
type State = (typeof STATES)[number]['value'];

/** The same readers, answered with nothing or not answered at all. No ask is invented. */
function staged(inbox: Inbox, state: State): Inbox {
  if (state === 'empty') {
    return {
      asks: [],
      source: { state: 'sample', asOf: null },
      readers: inbox.readers.map((reader) => ({
        ...reader,
        source: { state: 'sample', asOf: null },
        asks: 0,
        note: null,
      })),
    };
  }
  return {
    asks: [],
    source: { state: 'unknown', asOf: null, reason: 'The Engine did not answer.' },
    readers: inbox.readers.map((reader) => ({
      ...reader,
      source: { state: 'unknown', asOf: null, reason: 'No answer.' },
      asks: null,
      note: 'No answer.',
    })),
  };
}

function Bench() {
  const [search, setSearch] = useSearchParams();
  const state = STATES.find((item) => item.value === search.get('state'))?.value ?? 'now';
  const go = useGo();
  const { inbox, now } = useInbox();
  const tools = (
    <Segments
      ariaLabel="State shown in the lab"
      options={STATES}
      value={state}
      onSelect={(next) => setSearch({ state: next })}
    />
  );
  return (
    <div className={styles.lab}>
      {state === 'now' ? (
        <InboxStation tools={tools} />
      ) : (
        <InboxView inbox={staged(inbox, state)} now={now} go={go} tools={tools} />
      )}
    </div>
  );
}

export default function InboxLab() {
  return (
    <DomainsProvider>
      <EngineProvider>
        <LedgerProvider transport={desktopLedgerTransport() ?? undefined}>
          <StationProvider>
            <Bench />
          </StationProvider>
        </LedgerProvider>
      </EngineProvider>
    </DomainsProvider>
  );
}
