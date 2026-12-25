import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Panel, Truth, type Source } from '../../components/deck';
import kit from '../../components/kit/kit.module.css';
import { useAssemble } from '../../motion';
import { inboxWords, type Inbox, type Place } from './asks';
import { Evidence, type ReadRequest } from './Evidence';
import { GateGraph, OpenGate } from './GateGraph';
import { useGo } from './useGo';
import { useInbox } from './useInbox';
import styles from './Inbox.module.css';

/** A bare key must not act while the owner types, or while something lies over the screen. */
function isBusy(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return true;
  const target = event.target instanceof Element ? event.target : null;
  return Boolean(
    target?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]') ??
    document.querySelector('dialog[open], [aria-modal="true"]'),
  );
}

export function InboxView({
  inbox,
  now,
  go,
  readRequest,
  tools,
}: {
  inbox: Inbox;
  now: number;
  go: (place: Place) => void;
  readRequest?: ReadRequest;
  tools?: ReactNode;
}) {
  const { asks, readers, source } = inbox;
  const move = useAssemble('inbox');
  const [choice, setChoice] = useState({ id: '', index: 0 });
  const found = asks.findIndex((ask) => ask.id === choice.id);
  // An answered ask leaves the queue. The next one takes its place.
  const index = found >= 0 ? found : Math.min(choice.index, Math.max(0, asks.length - 1));
  const ask = asks[index];
  const rowRef = useRef(new Map<string, HTMLButtonElement>());

  const pickAt = useCallback(
    (at: number, focus = true) => {
      const next = asks[Math.min(asks.length - 1, Math.max(0, at))];
      if (!next) return;
      setChoice({ id: next.id, index: asks.indexOf(next) });
      const row = rowRef.current.get(next.id);
      if (focus) row?.focus();
      row?.scrollIntoView?.({ block: 'nearest' });
    },
    [asks],
  );

  const actions = useMemo(() => {
    const missing = (id: string) =>
      asks.some((item) => item.id === id) ? null : 'It does not wait in the Inbox any more.';
    const reader = (id: string) => readers.find((item) => item.id === id);
    const name = (id: string) => asks.find((item) => item.id === id)?.title ?? 'this item';
    return {
      pick: {
        name: 'inbox.pick',
        label: (id) => `Show the evidence for ${name(id)}`,
        blocked: missing,
        run: (id) => pickAt(asks.findIndex((item) => item.id === id)),
      } satisfies NamedAction,
      open: {
        name: 'inbox.open',
        label: (id) => `Open ${name(id)} on its own screen. This approves nothing.`,
        blocked: missing,
        run: (id) => {
          const item = asks.find((entry) => entry.id === id);
          if (item) go(item.place);
        },
      } satisfies NamedAction,
      look: {
        name: 'inbox.look',
        label: (id) => `Look at ${reader(id)?.name ?? 'this module'} on its own screen`,
        blocked: (id) => (reader(id)?.place ? null : 'No screen shows it.'),
        run: (id) => go(reader(id)!.place!),
      } satisfies NamedAction,
    };
  }, [asks, readers, go, pickAt]);
  // Without a queue there is nothing to pick or open, only a place to look.
  useEffect(
    () => registerActions(ask ? [actions.open, actions.pick] : [actions.look]),
    [actions, ask],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isBusy(event) || event.shiftKey || !ask) return;
      const { key } = event;
      const step = { j: index + 1, ArrowDown: index + 1, k: index - 1, ArrowUp: index - 1 }[key];
      const target = event.target instanceof Element ? event.target : null;
      const onRow = [...rowRef.current.values()].some((row) => row === target);
      if (key === 'j' || key === 'k') pickAt(step!);
      // These have a meaning of their own on other controls and when a panel scrolls.
      else if (!onRow && target !== document.body) return;
      else if (step !== undefined) pickAt(step);
      else if (key === 'Home') pickAt(0);
      else if (key === 'End') pickAt(asks.length - 1);
      else if (key === 'Enter') actions.open.run(ask.id);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, ask, asks.length, index, pickAt]);

  const evidence: Source = ask
    ? {
        state: ask.state,
        asOf: ask.asOf,
      }
    : source;
  const hero = move(0);
  return (
    <section className={styles.screen} data-testid="inbox-station">
      <header className={styles.head}>
        <div>
          <h1>Inbox</h1>
          <p className={styles.words} data-testid="inbox-words" aria-live="polite">
            {inboxWords(inbox)}
          </p>
        </div>
        <div className={styles.tools}>
          {tools}
          {ask ? (
            <p>
              <kbd className={kit.key}>j</kbd> <kbd className={kit.key}>k</kbd> move{' '}
              <kbd className={kit.key}>Enter</kbd> opens
            </p>
          ) : null}
        </div>
      </header>
      <div className={styles.body} data-empty={!ask || undefined}>
        <Panel
          {...hero}
          className={[styles.hero, hero.className].filter(Boolean).join(' ')}
          hero
          title={ask ? 'What your answers let go' : 'What asks for you'}
          source={source}
          data-testid="inbox-hero"
        >
          {ask ? (
            <GateGraph
              asks={asks}
              picked={ask.id}
              now={now}
              state={source.state}
              rowRef={rowRef}
              onPick={actions.pick.run}
            />
          ) : (
            <OpenGate readers={readers} look={actions.look} />
          )}
        </Panel>
        {ask ? (
          <section className={styles.readers} aria-label="Where the Inbox looked">
            <h2>Where I looked</h2>
            <ul>
              {readers.map((reader) => (
                <li
                  key={reader.id}
                  data-testid={`inbox-reader-${reader.id}`}
                  title={reader.note ?? undefined}
                >
                  <b>{reader.name}</b>
                  <span>
                    {reader.asks === null
                      ? 'not known'
                      : reader.asks
                        ? `${reader.asks} ${reader.asks === 1 ? 'waits' : 'wait'}`
                        : 'asks nothing'}
                  </span>
                  <Truth source={reader.source} />
                  {reader.note && reader.note !== reader.source.reason ? (
                    <small>{reader.note}</small>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {ask ? (
          <Evidence
            ask={ask}
            source={evidence}
            open={actions.open}
            readRequest={readRequest}
            now={now}
            move={move(1)}
          />
        ) : null}
      </div>
    </section>
  );
}

/** Everything that needs a yes or an answer from the owner, from every module, in one queue. */
export function InboxStation({ tools }: { tools?: ReactNode }) {
  const { inbox, now, requests } = useInbox();
  return (
    <InboxView
      inbox={inbox}
      now={now}
      go={useGo()}
      readRequest={requests.adapter.read}
      tools={tools}
    />
  );
}
