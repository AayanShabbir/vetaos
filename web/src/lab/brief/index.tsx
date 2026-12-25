import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Segments } from '../../components/kit/kit';
import { DomainsProvider } from '../../data/domainsStore';
import { EngineProvider } from '../../data/engineStore';
import { desktopLedgerTransport } from '../../desktop/bridge';
import { LedgerProvider } from '../../ledger/ledgerStore';
import { StationProvider } from '../../shell/useStation';
import { BriefStation } from '../../stations/brief/BriefStation';
import { INITIAL_LIFE_TASKS, INITIAL_ROUTINE_ANCHORS } from '../../data/life';
import { DEMO_SNAPSHOT } from '../../data/savant';
import { INITIAL_SCHOOL_DUE_ITEMS } from '../../data/school';
import type { Visit } from '../../stations/brief/visit';
import styles from './lab.module.css';

const STATES = [
  { value: 'now', label: 'Now' },
  { value: 'morning', label: '07:40' },
  { value: 'night', label: '21:30' },
  { value: 'first', label: 'First visit' },
] as const;

/** SAMPLE. An earlier look at the sample stores, so that the lab has something that changed since. */
function sampleVisit(at: Date): Visit {
  const life = [...INITIAL_LIFE_TASKS, ...INITIAL_ROUTINE_ANCHORS];
  return {
    at: new Date(at.getTime() - 9 * 3_600_000).toISOString(),
    facts: {
      ...Object.fromEntries(life.map((item) => [`life:${item.id}`, 'open'])),
      ...Object.fromEntries(INITIAL_SCHOOL_DUE_ITEMS.map((item) => [`school:${item.id}`, 'open'])),
      ...Object.fromEntries(
        DEMO_SNAPSHOT.tasks.map((task) => [`task:${task.task_id}`, task.status.replace('-', ' ')]),
      ),
      'task:demo-s02': 'waits for you',
      'signin:opencode': 'waits for you',
      'request:example-1': 'waits for you',
      'pull:example/vetaos#41': 'running',
      'pull:example/vetaos#42': 'running',
      'pull:example/vetaos#39': 'needs review',
    },
  };
}

function Bench() {
  const [search, setSearch] = useSearchParams();
  const state = STATES.find((item) => item.value === search.get('state'))?.value ?? 'now';
  const staged = useMemo(() => {
    if (state === 'now') return {};
    const at = new Date();
    if (state === 'night') at.setHours(21, 30, 0, 0);
    else at.setHours(7, 40, 0, 0);
    return { at, last: state === 'first' ? null : sampleVisit(at) };
  }, [state]);
  return (
    <div className={styles.lab}>
      <BriefStation
        key={state}
        {...staged}
        tools={
          <Segments
            ariaLabel="State shown in the lab"
            options={STATES}
            value={state}
            onSelect={(next) => setSearch({ state: next })}
          />
        }
      />
    </div>
  );
}

export default function BriefLab() {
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
