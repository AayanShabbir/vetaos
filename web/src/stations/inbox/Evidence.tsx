import { useEffect, useState } from 'react';
import type { NamedAction } from '../../actions/namedActions';
import { Ladder, Panel, Truth, type Source } from '../../components/deck';
import { Btn, KeyValue, SectionTitle, StateChip } from '../../components/kit/kit';
import kit from '../../components/kit/kit.module.css';
import type { MoveProps } from '../../motion';
import { latest } from '../../requests/useEngineData';
import type { createRequestAdapter } from '../../requests/requestAdapter';
import { openLabel, plural, readSource, requestFacts, type Ask } from './asks';
import styles from './Inbox.module.css';

export type ReadRequest = ReturnType<typeof createRequestAdapter>['read'];

/**
 * A request has more to show than its row. It is read when it is picked and again when the list is
 * newer. It is a read of its own, so it says its own age and never borrows the one of the list.
 */
function RequestProof({
  id,
  read,
  listed,
  sample,
  now,
}: {
  id: string;
  read: ReadRequest;
  /** When the list was read. */
  listed: string | null;
  sample: boolean;
  now: number;
}) {
  const [reply, setReply] = useState<Awaited<ReturnType<ReadRequest>> | null>(null);
  useEffect(() => {
    let here = true;
    void read(id).then((next) => {
      if (here) setReply(next);
    });
    return () => {
      here = false;
    };
  }, [id, read, listed]);
  const detail = latest(reply)?.data;
  const own = readSource(reply, now);
  const source: Source = !reply
    ? { ...own, reason: 'Reading the limits.' }
    : sample && detail
      ? { state: 'sample', asOf: null }
      : own;
  return (
    <section className={styles.block}>
      <div className={styles.own} data-testid="inbox-limits-source">
        <SectionTitle>Limits it is bound to</SectionTitle>
        <Truth source={source} />
      </div>
      {detail ? <KeyValue rows={requestFacts(detail)} /> : null}
    </section>
  );
}

export function Evidence({
  ask,
  source,
  open,
  readRequest,
  now,
  move,
}: {
  ask: Ask;
  source: Source;
  open: NamedAction;
  readRequest?: ReadRequest;
  now: number;
  move: MoveProps;
}) {
  const lines = ask.files.map((file) => ({
    id: file.path,
    label: file.path.split('/').pop() ?? file.path,
    value: file.additions + file.deletions,
  }));
  const [kind, ...rest] = ask.id.split(':');
  return (
    <Panel
      {...move}
      className={[styles.evidence, move.className].filter(Boolean).join(' ')}
      title="Evidence"
      source={source}
      data-testid="inbox-evidence"
    >
      <div className={styles.lead}>
        <StateChip tone="wait">
          {ask.origin} wants {ask.want}
        </StateChip>
        <h3>{ask.title}</h3>
        <p className={styles.question}>{ask.question}</p>
        {ask.about ? <p>{ask.about}</p> : null}
        <div className={styles.openLine}>
          <Btn variant="chosen" action={open} arg={ask.id} data-testid="inbox-open">
            {openLabel(ask.place)}
          </Btn>
          <span>
            <kbd className={kit.key}>Enter</kbd> does the same. Nothing is answered here.
          </span>
        </div>
      </div>
      <div className={styles.blocks}>
        <section className={styles.block}>
          <SectionTitle>If you wait</SectionTitle>
          {ask.holds?.length ? (
            <>
              <p>{plural(ask.holds.length, 'task')} cannot start:</p>
              <ul className={styles.facts}>
                {ask.holds.map((item) => (
                  <li key={item.id}>
                    <StateChip tone="wait">{item.title}</StateChip>
                    {item.who ? <span>{item.who}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>{ask.holdsNote}</p>
          )}
        </section>
        <section className={styles.block}>
          <SectionTitle>How you answer</SectionTitle>
          <p>{ask.confirm}</p>
        </section>
        {ask.facts.length ? (
          <section className={styles.block}>
            <SectionTitle>Facts</SectionTitle>
            <KeyValue rows={ask.facts} />
          </section>
        ) : null}
        {kind === 'request' && readRequest ? (
          <RequestProof
            key={ask.id}
            id={rest.join(':')}
            read={readRequest}
            listed={ask.asOf}
            sample={ask.state === 'sample'}
            now={now}
          />
        ) : null}
        {ask.proof
          .filter((item) => item.lines.length)
          .map((item) => (
            <section key={item.title} className={styles.block}>
              <SectionTitle>{item.title}</SectionTitle>
              <ul className={styles.facts}>
                {item.lines.map((line, index) => (
                  <li key={index}>
                    <StateChip tone={line.tone}>{line.text}</StateChip>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        {lines.length ? (
          <section className={styles.block}>
            <SectionTitle>Changed lines by file</SectionTitle>
            <Ladder label="Changed lines by file" rows={lines} />
          </section>
        ) : null}
      </div>
    </Panel>
  );
}
