import { Panel, Truth, type Source } from '../../../../components/deck';
import { Verdict } from '../../../../components/deck/Frame';
import { useEngine } from '../../../../data/engineStore';
import { useLedger } from '../../../../ledger/ledgerStore';
import { knowledgeServiceReading, ledgerServiceReading, type ServiceReading } from '../../fleet/fleetOverview';
import { useBroke } from './LinkLayer';
import styles from '../EngineMapView.module.css';

interface Read {
  name: string;
  reading: ServiceReading;
  source: Source;
}

function sourceOf(status: string, reading: ServiceReading, asOf: string | null): Source {
  // The badge never says more than the reading does.
  if (reading.word === 'Up' && status === 'live') return { state: 'live', asOf };
  if (reading.word === 'Up' && status === 'cached') return { state: 'stale', asOf };
  return { state: 'unknown', asOf: null, reason: reading.detail };
}

function ReadRow({ name, reading, source }: Read) {
  const up = source.state !== 'unknown';
  // Not asked yet and asking again are not faults. Only a read that worked and then failed breaks the line.
  const failed = reading.tone === 'fail';
  const broke = useBroke(failed, up);
  return (
    <li data-read={name}>
      <span className={styles.readName}>{name}</span>
      <svg className={styles.readLine} data-down={!up || undefined} data-broke={broke || undefined} aria-hidden="true">
        <line x1="0" x2="100%" y1="6.5" y2="6.5" />
      </svg>
      {/* Broken but safe: a read that failed puts no run and no data in danger, so it is amber. */}
      {up ? null : <Verdict signal={{ tone: failed ? 'wait' : 'idle', word: reading.word }} />}
      <Truth source={{ ...source, reason: reading.detail }} />
    </li>
  );
}

const readAt = ({ source }: Read) => Date.parse(source.asOf ?? '') || 0;

/** Stale before live, then the oldest: a badge must not give the age of the younger read. */
const weakestFirst = (a: Read, b: Read) =>
  Number(b.source.state === 'stale') - Number(a.source.state === 'stale') || readAt(a) - readAt(b);

/** The only links the app itself reads. They have their own badges, apart from the example around them. */
export function RealReads() {
  const { workspaceReadStatus, liveWorkspaces, liveFetchedAt } = useEngine();
  const { ledgerReadStatus, ledgerResult } = useLedger();
  const ledger = ledgerServiceReading(ledgerReadStatus, ledgerResult);
  const knowledge = knowledgeServiceReading(workspaceReadStatus, liveWorkspaces, liveFetchedAt);
  const ledgerAt = ledgerResult && 'fetched_at' in ledgerResult ? ledgerResult.fetched_at : null;
  const reads: Read[] = [
    { name: 'Engine ledger', reading: ledger, source: sourceOf(ledgerReadStatus, ledger, ledgerAt) },
    {
      name: 'Knowledge API',
      reading: knowledge,
      source: sourceOf(workspaceReadStatus, knowledge, liveFetchedAt),
    },
  ];
  const known = reads.filter((read) => read.source.state !== 'unknown');
  // The panel is only as good as its weakest part.
  const whole: Source =
    known.length < reads.length
      ? { state: 'unknown', asOf: null, reason: `${known.length} of ${reads.length} links read` }
      : [...known].sort(weakestFirst)[0]!.source;
  return (
    <Panel title="Links of this window" source={whole} className={styles.reads}>
      <ul className={styles.readList}>
        {reads.map((read) => (
          <ReadRow key={read.name} {...read} />
        ))}
      </ul>
    </Panel>
  );
}
