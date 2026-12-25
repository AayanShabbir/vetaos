import type { KeyboardEvent, Ref } from 'react';
import { Panel, Truth } from '../../../../components/deck';
import { Btn, Meta, Row, RowList, StateChip } from '../../../../components/kit/kit';
import type { Need } from '../overviewNeeds';
import { spanShort } from '../overviewRuns';
import { SAMPLE } from '../overviewStory';
import styles from './NeedsYou.module.css';

const MARKS = 5;

/** How much other work a need holds up: a number, and one block for each piece of work. */
function Holds({ need }: { need: Need }) {
  const count = need.holds?.length ?? null;
  return (
    <span className={styles.holds} data-count={count ?? 'unknown'}>
      <span className={styles.figure}>{count ?? '?'}</span>
      <span className={styles.blocks} aria-hidden="true">
        {Array.from({ length: Math.min(MARKS, count ?? 0) }, (_, i) => (
          <span key={i} />
        ))}
      </span>
      <span className="sr-only">{count === null ? 'work it holds up is not known' : `${count} held up`}</span>
    </span>
  );
}

export function NeedsYou({
  needs,
  waiting,
  hidden,
  toolName,
  now,
  liveNow,
  unread,
  roomy,
  selectedId,
  openedId,
  rowRef,
  onOpen,
  onKey,
  onGo,
}: {
  needs: readonly Need[];
  /** All that waits for the owner, as the Inbox counts it. Null when that is not known. */
  waiting: number | null;
  /** How many the filter leaves out. */
  hidden: number;
  toolName: string | null;
  now: number;
  liveNow: number;
  /** Why no pull request could be read, so an approval may be missing from the list. */
  unread: string | null;
  /** There is room to say why. */
  roomy: boolean;
  selectedId: string;
  openedId: string | null;
  rowRef: (id: string) => Ref<HTMLButtonElement>;
  onOpen: (id: string) => void;
  onKey: (event: KeyboardEvent<HTMLButtonElement>, id: string) => void;
  onGo: (need: Need) => void;
}) {
  const yours = needs.filter((need) => need.decision);
  const others = needs.filter((need) => !need.decision);
  const row = (need: Need) => {
    const selected = need.id === selectedId;
    return (
      <li key={need.id} className={styles.need} data-on={selected || undefined} data-decision={need.decision || undefined}>
        <Holds need={need} />
        <Row
          ref={rowRef(need.id)}
          className={styles.row}
          data-testid={`g02-alert-row-${need.number}`}
          aria-current={selected ? 'true' : undefined}
          aria-expanded={openedId === need.id}
          aria-controls={openedId === need.id ? 'g02-alert-detail' : undefined}
          tabIndex={selected ? 0 : -1}
          onClick={() => onOpen(need.id)}
          onKeyDown={(event) => onKey(event, need.id)}
          title={
            <>
              <span className={styles.verb}>{need.verb}</span> {need.title}
            </>
          }
        />
        <p className={styles.why}>{need.reason}</p>
        {need.holds?.length ? <p className={styles.what}>{`Holds up: ${need.holds.join(' · ')}`}</p> : null}
        <span className={styles.foot}>
          <StateChip tone={need.tone} data-testid={`g02-alert-state-${need.number}`}>
            {need.state}
          </StateChip>
          {need.since === null ? null : <Meta>{spanShort((need.source ? liveNow : now) - need.since)}</Meta>}
          {need.source ? <Truth source={need.source} /> : null}
          <Btn
            variant={need.id === needs[0]!.id && need.decision ? 'chosen' : 'outline'}
            className={styles.go}
            data-testid={`g02-alert-action-${need.number}`}
            title={need.scope}
            onClick={() => onGo(need)}
          >
            {need.actionLabel}
          </Btn>
        </span>
      </li>
    );
  };
  // The Inbox also holds sign-ins and requests, which are not listed here.
  const elsewhere = toolName || waiting === null ? 0 : waiting - yours.length;
  return (
    <Panel title={`Needs you · ${yours.length}`} source={SAMPLE} className={styles.panel} data-roomy={roomy || undefined}>
      <Meta>
        {[yours.length ? 'Your decision · most held up first' : '', elsewhere > 0 ? `${elsewhere} more in the Inbox` : '', hidden ? `${hidden} not about ${toolName}` : '']
          .filter(Boolean)
          .join(' · ')}
      </Meta>
      {unread ? <Meta>{`Pull requests not read, so an approval may be missing · ${unread}`}</Meta> : null}
      {yours.length ? (
        <RowList style={{ flexGrow: yours.length }}>{yours.map(row)}</RowList>
      ) : (
        <StateChip tone="ok">{toolName ? `Nothing about ${toolName} needs you` : 'Nothing needs you'}</StateChip>
      )}
      {others.length ? (
        <>
          <h3 className={styles.sub}>{`To look at · ${others.length}`}</h3>
          <RowList aria-label="To look at" style={{ flexGrow: others.length }}>
            {others.map(row)}
          </RowList>
        </>
      ) : null}
    </Panel>
  );
}
