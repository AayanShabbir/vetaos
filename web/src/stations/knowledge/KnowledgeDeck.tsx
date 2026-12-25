import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActionButton } from '../../actions/ActionButton';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Dialog } from '../../components/Dialog';
import { Panel } from '../../components/deck';
import { Btn, KeyValue, Meta, StateChip } from '../../components/kit/kit';
import { KnowledgeMap, type MapHandle } from './KnowledgeMap';
import type { Place } from './knowledgeAnchor';
import {
  clearKnowledgeAnchor,
  focusKnowledgeAnchor,
  setTrail,
  useTrail,
  type Step,
  type Via,
} from './knowledgeSelection';
import { sendOnce, useSending } from './knowledgeWrites';
import { keepPlaces, layoutVault, readPlaces } from './mapLayout';
import { AskPanel } from './parts/AskPanel';
import { OrphanPanel, StalePanel } from './parts/CarePanels';
import { Mark, markOf } from './parts/Mark';
import { NoteList } from './parts/NoteList';
import { Reader, rowsOf } from './parts/Reader';
import { Timeline } from './parts/Timeline';
import { TopicPanel } from './parts/TopicPanel';
import { TrailBar } from './parts/TrailBar';
import {
  ageOf,
  applyChanges,
  ask,
  askAbout,
  findStale,
  indexVault,
  nameOf,
  plural,
  type Change,
  type Vault,
} from './vault';
import styles from './KnowledgeStation.module.css';

export type KnowledgePane = 'search' | 'graph' | 'outline' | 'properties';

const YEAR = 365;
/** Up to this many notes, the whole vault also stands beside the map as a list. */
const LIST_CAP = 30;
const VIAS: ReadonlySet<string> = new Set<Via>([
  'start',
  'map',
  'link',
  'search',
  'stale',
  'orphan',
  'decision',
  'outline',
  'list',
]);

/** The question on the screen. `off` says why its change can no longer be made; then it stays off. */
type Pending = { change: Change; title: string; off: string | null };
type Outcome = { tone: 'ok' | 'wait' | 'fail'; text: string };

/** "stale:kiln-tension" says where the owner came from. A bare id came from a list or a command. */
function readStep(arg: string): Step {
  const cut = arg.indexOf(':');
  const via = arg.slice(0, cut);
  return cut > 0 && VIAS.has(via)
    ? { id: arg.slice(cut + 1), via: via as Via }
    : { id: arg, via: 'list' };
}

/** The places of a vault that was laid out before in this window. */
const placed = new WeakMap<Vault, Map<string, Place>>();

export function KnowledgeDeck({
  vault: given,
  pane,
  wide,
  live,
  onPane,
  onWrite,
  sourcePanel,
}: {
  vault: Vault;
  pane: KnowledgePane;
  wide: boolean;
  /** False for the copy that is leaving the screen: it takes no keys and no commands. */
  live: boolean;
  onPane: (pane: KnowledgePane) => void;
  /** Sends one confirmed change through the hub. Without it a real vault cannot be changed from here. */
  onWrite?: (change: Change) => Promise<void>;
  sourcePanel: ReactNode;
}) {
  const [changes, setChanges] = useState<readonly Change[]>([]);
  const [question, setQuestion] = useState('');
  const [limit, setLimit] = useState(YEAR);
  const [pending, setPending] = useState<Pending | null>(null);
  const [outcome, setOutcome] = useState<(Outcome & { note: string }) | null>(null);
  const map = useRef<MapHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const confirmBox = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const asker = useRef<Element | null>(null);
  const held = useRef<Element | null>(null);
  const sending = useSending();

  const sample = given.source.state === 'sample';
  const vault = useMemo(() => applyChanges(given, changes), [given, changes]);
  const index = useMemo(() => indexVault(vault), [vault]);
  const source = vault.source;

  // The kept places come first, so the map looks the same as last time. A note that just got its first
  // link leaves the rim and finds a place beside its new neighbour.
  const places = useMemo(() => {
    const before = placed.get(vault);
    if (before) return before;
    const kept: Map<string, Place> = readPlaces(given.id);
    for (const change of changes) if (change.kind === 'link') kept.delete(change.note);
    const next = layoutVault(index, kept);
    placed.set(vault, next);
    return next;
  }, [given.id, vault, changes, index]);
  // A change to the sample is gone after a reload, so its new place is not kept either.
  const lasting = !sample || changes.length === 0;
  useEffect(() => {
    if (lasting) keepPlaces(given.id, places);
  }, [lasting, given.id, places]);

  const trail = useTrail();
  const steps = useMemo<readonly Step[]>(() => {
    const known = trail.steps.filter((step) => index.byId.has(step.id));
    return known.length || !vault.opensAtStart || trail.open === false
      ? known
      : [{ id: vault.start, via: 'start' }];
  }, [trail, index, vault]);
  const lastId = steps[steps.length - 1]?.id ?? null;
  const isOpen = (trail.open ?? vault.opensAtStart ?? false) && lastId !== null;
  const openId = isOpen ? lastId : null;
  const note = openId ? index.byId.get(openId)! : null;
  const subject = note ?? index.byId.get(vault.start) ?? vault.notes[0]!;
  const trailIds = useMemo(() => steps.map((step) => step.id), [steps]);

  const stale = useMemo(() => findStale(index, limit), [index, limit]);
  const typed = question.trim();
  const asked = typed || (note ? nameOf(note) : null);
  const answer = useMemo(
    () => (typed || !openId ? ask(index, typed, limit) : askAbout(index, openId, limit)),
    [index, typed, openId, limit],
  );
  const hits = useMemo(
    () => (typed ? new Set(answer.hits.map((hit) => hit.id)) : null),
    [typed, answer],
  );

  useEffect(() => {
    if (!live) return;
    focusKnowledgeAnchor(lastId);
  }, [live, lastId]);
  useEffect(() => () => clearKnowledgeAnchor(), []);

  const openNote = (step: Step) => {
    if (!index.byId.has(step.id)) return;
    if (
      document.activeElement instanceof HTMLElement &&
      root.current?.contains(document.activeElement)
    ) {
      opener.current = document.activeElement;
    }
    setTrail({ steps: step.id === lastId ? steps : [...steps, step], open: true });
  };
  const closeNote = () => {
    setTrail({ steps, open: false });
    const back = opener.current;
    if (back?.isConnected) back.focus();
  };
  const title = (id: string) => index.byId.get(id)?.title ?? id;
  const missing = (id: string) =>
    index.byId.has(id) ? null : 'No note with this name is in the vault.';
  const noPort = sample || onWrite ? null : 'The hub has no write port for notes in this build.';
  const keyOf = (id: string) => `${given.id}\n${id}`;
  /** Why no change to this note can start now. */
  const cannotWrite = (id: string) =>
    missing(id) ??
    noPort ??
    (sending.has(keyOf(id)) ? 'The hub has not answered the last change to this note yet.' : null);
  /** Why this change cannot be made. Asked before the question, while it stands, and at the confirm. */
  const cannotMake = (change: Change): string | null => {
    const now = index.byId.get(change.note);
    if (!now) return missing(change.note);
    if (change.kind === 'link') {
      if (missing(change.to)) return 'The note to link to is not in the vault.';
      if (change.note === change.to) return 'A note cannot link to itself.';
      if (now.links.includes(change.to)) return 'This link is there already.';
    }
    const reason = cannotWrite(change.note);
    if (reason || change.kind === 'link') return reason;
    if (ageOf(now, vault.today) === 0) return 'It was checked today.';
    return change.on === vault.today ? null : 'The vault is at another day now.';
  };
  const askFor = (change: Change) => {
    asker.current = document.activeElement;
    setPending({ change, title: title(change.note), off: null });
  };
  // The hub can send other notes while the question stands. A question that lost its ground does not come
  // back to life when the note does: the owner is asked again.
  const off = pending && !pending.off ? cannotMake(pending.change) : null;
  if (pending && off) setPending({ ...pending, off });

  const confirm = async () => {
    if (!pending || pending.off || cannotMake(pending.change)) return;
    const { change } = pending;
    setPending(null);
    if (sample) {
      setChanges((old) => [...old, change]);
      setOutcome({
        note: change.note,
        tone: 'ok',
        text: 'Changed in this sample only. Nothing was sent.',
      });
      return;
    }
    const sent = sendOnce(keyOf(change.note), () => onWrite!(change));
    if (!sent) return;
    setOutcome({ note: change.note, tone: 'wait', text: 'Sent to the hub, no answer yet.' });
    try {
      await sent;
      if (root.current?.contains(document.activeElement)) held.current = document.activeElement;
      setChanges((old) => [...old, change]);
      setOutcome({ note: change.note, tone: 'ok', text: 'Written. The hub confirmed it.' });
    } catch {
      setOutcome({
        note: change.note,
        tone: 'fail',
        text: 'Not written. The hub refused it, the note is as it was.',
      });
    }
  };

  const focusReader = () =>
    root.current
      ?.querySelector<HTMLElement>(
        '[data-testid="knowledge-reader-close"], [data-testid="knowledge-start"] button',
      )
      ?.focus();

  // The question takes the focus, the safe answer first. After it the focus goes back to what asked, or
  // to the reader when the change took that button away.
  useEffect(() => {
    if (pending) {
      confirmBox.current
        ?.querySelector<HTMLElement>('[data-testid="knowledge-confirm-no"]')
        ?.focus();
      return;
    }
    const back = asker.current;
    if (!back) return;
    asker.current = null;
    if (back instanceof HTMLElement && back.isConnected && back !== document.body) {
      back.focus();
      held.current = back;
    } else focusReader();
  }, [pending]);

  // The hub answers later, and its answer or its next notes can take that button away. Focus that the
  // owner put somewhere else in the meantime stays there.
  useEffect(() => {
    const had = held.current;
    if (!had) return;
    const lost = document.activeElement === document.body;
    if (had.isConnected && (lost || document.activeElement === had)) return;
    held.current = null;
    if (lost) focusReader();
  });

  const actions = {
    open: {
      name: 'knowledge.open',
      label: (arg) => `Open the note "${title(readStep(arg).id)}"`,
      blocked: (arg) => missing(readStep(arg).id),
      run: (arg) => openNote(readStep(arg)),
    },
    section: {
      name: 'knowledge.openSection',
      label: (arg) => `Read part ${arg} of "${subject.title}"`,
      blocked: (arg) => (subject.sections[Number(arg) - 1] ? null : 'The note has no such part.'),
      run: (arg) => {
        openNote({ id: subject.id, via: 'outline' });
        requestAnimationFrame(() =>
          document
            .getElementById(`knowledge-section-${arg}`)
            ?.scrollIntoView?.({ block: 'nearest' }),
        );
      },
    },
    staleAfter: {
      name: 'knowledge.staleAfter',
      label: (arg) => `Ask for a check after ${arg} days`,
      blocked: (arg) => (Number(arg) >= 30 && Number(arg) <= 690 ? null : 'Choose 30 to 690 days.'),
      run: (arg) => setLimit(Number(arg)),
    },
    close: {
      name: 'knowledge.closeReader',
      label: () => 'Close the open note',
      blocked: () => (note ? null : 'No note is open.'),
      run: closeNote,
    },
    previous: {
      name: 'knowledge.previous',
      label: () => 'Go back to the note before',
      blocked: () => (steps.length > 1 ? null : 'There is no note before this one.'),
      run: () => setTrail({ steps: steps.slice(0, -1), open: true }),
    },
    goTo: {
      name: 'knowledge.trailStep',
      label: (arg) => `Go back to step ${arg}`,
      blocked: (arg) => (steps[Number(arg) - 1] ? null : 'The trail has no such step.'),
      run: (arg) => setTrail({ steps: steps.slice(0, Number(arg)), open: true }),
    },
    ask: {
      name: 'knowledge.ask',
      label: (arg) => `Show what the notes say about "${arg}"`,
      run: (arg) => {
        setQuestion(arg);
        onPane('search');
      },
    },
    clear: {
      name: 'knowledge.clearQuestion',
      label: () => 'Clear the question',
      blocked: () => (typed ? null : 'Nothing is asked.'),
      run: () => setQuestion(''),
    },
    zoomIn: {
      name: 'knowledge.zoomIn',
      label: () => 'Zoom in on the map',
      run: () => map.current?.zoom(1.5),
    },
    zoomOut: {
      name: 'knowledge.zoomOut',
      label: () => 'Zoom out on the map',
      run: () => map.current?.zoom(1 / 1.5),
    },
    fit: {
      name: 'knowledge.wholeMap',
      label: () => 'Show the whole map',
      run: () => map.current?.fit(),
    },
    show: {
      name: 'knowledge.zoomToNote',
      label: (arg) => `Zoom the map to "${title(arg)}"`,
      blocked: missing,
      run: (arg) => map.current?.goTo(arg),
    },
    check: {
      name: 'knowledge.markChecked',
      label: (arg) => `Mark "${title(arg)}" as checked, after a confirm`,
      blocked: (arg) => cannotMake({ kind: 'check', note: arg, on: vault.today }),
      run: (arg) => askFor({ kind: 'check', note: arg, on: vault.today }),
    },
    link: {
      name: 'knowledge.linkNote',
      label: (arg) => `Link ${arg.split('>').map(title).join(' to ')}, after a confirm`,
      blocked: (arg) => {
        const [from = '', to = ''] = arg.split('>');
        return cannotMake({ kind: 'link', note: from, to });
      },
      run: (arg) => {
        const [from = '', to = ''] = arg.split('>');
        askFor({ kind: 'link', note: from, to });
      },
    },
    confirm: {
      name: 'knowledge.confirmWrite',
      label: () => 'Confirm the change to the note',
      blocked: () => (pending ? pending.off : 'No change waits for a confirm.'),
      run: () => void confirm(),
    },
    cancel: {
      name: 'knowledge.cancelWrite',
      label: () => 'Leave the note as it is',
      blocked: () => (pending ? null : 'No change waits for a confirm.'),
      run: () => setPending(null),
    },
  } satisfies Record<string, NamedAction>;
  // Every render has its own closures, so the registry gets the newest ones each time.
  useEffect(() => (live ? registerActions(Object.values(actions)) : undefined));

  // Escape closes a note the owner opened, before the shell takes Escape to leave the station.
  const escapes = live && isOpen && trail.open === true && !pending;
  const close = useRef(closeNote);
  useEffect(() => {
    close.current = closeNote;
  });
  useEffect(() => {
    if (!escapes) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const held = document.activeElement;
      if (held && held !== document.body && !root.current?.closest('section')?.contains(held))
        return;
      event.preventDefault();
      event.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [escapes]);

  const rowOf = (item: Vault['notes'][number]) => {
    const age = ageOf(item, vault.today);
    return {
      id: item.id,
      title: item.title,
      mark: <Mark {...markOf(item, index.near.get(item.id)!.size, age, limit)} />,
      meta: age === null ? 'no date' : `${age}d`,
    };
  };
  const showAnswer = pane === 'search' || wide;
  const matching = typed || vault.notes.length > LIST_CAP ? answer.hits : vault.notes;

  const askPanel = (
    <AskPanel
      vault={vault}
      source={source}
      question={question}
      asked={asked}
      answer={answer}
      full={showAnswer}
      rows={showAnswer ? matching.map(rowOf) : []}
      chosen={openId}
      open={actions.open}
      ask={actions.ask}
      onType={setQuestion}
    />
  );
  const care = (
    <>
      <StalePanel
        index={index}
        source={source}
        stale={stale}
        limit={limit}
        onLimit={setLimit}
        open={actions.open}
        chosen={openId}
      />
      <OrphanPanel
        index={index}
        source={source}
        limit={limit}
        open={actions.open}
        chosen={openId}
      />
    </>
  );
  const below = [...index.near.get(subject.id)!].filter(
    (id) => index.near.get(id)!.size < index.near.get(subject.id)!.size,
  );
  const cap = `${vault.notes.length} of ${LIST_CAP} nodes`;

  const paneContent: Record<KnowledgePane, ReactNode> = {
    search: null,
    graph:
      vault.notes.length <= LIST_CAP ? (
        <Panel
          title="Notes"
          source={source}
          className={styles.fill}
          data-testid="knowledge-graph-nodes"
        >
          <Meta>
            <span data-testid="knowledge-graph-cap">{cap}</span>
          </Meta>
          <NoteList
            label={sample ? 'Example graph nodes' : 'Notes in this vault'}
            via="list"
            action={actions.open}
            chosen={openId}
            rows={vault.notes.map((item) => ({ ...rowOf(item), title: nameOf(item) }))}
          />
        </Panel>
      ) : wide ? null : (
        care
      ),
    outline: (
      <Panel
        title="Outline"
        source={source}
        className={styles.fill}
        data-testid="knowledge-outline-panel"
      >
        <h3 className={styles.subject}>{subject.title}</h3>
        <ol className={styles.outline} data-testid="knowledge-outline-sections">
          {subject.sections.map((section, i) => (
            <li key={section.heading}>
              <ActionButton action={actions.section} arg={String(i + 1)}>
                <span>{i + 1}</span>
                <strong>{section.heading}</strong>
                <Meta>{section.text}</Meta>
              </ActionButton>
            </li>
          ))}
        </ol>
        {below.length ? (
          <>
            <h3 className={styles.subject}>Under this note</h3>
            <NoteList
              label="Under this note"
              via="outline"
              action={actions.open}
              rows={rowsOf(index, below, limit)}
            />
          </>
        ) : null}
      </Panel>
    ),
    properties: (
      <>
        <Panel
          title="Properties"
          source={source}
          className={styles.natural}
          data-testid="knowledge-properties-panel"
        >
          <h3 className={styles.subject}>{subject.title}</h3>
          <KeyValue
            rows={[
              ['Type', sample ? `Example ${subject.kind}` : subject.kind],
              ['Topic', subject.topic ?? 'none'],
              ['Kept in', subject.origin],
              ['Checked', subject.checked ?? 'not known'],
              ...(subject.decided ? ([['Decided', subject.decided]] as const) : []),
              ['Links out', new Set(subject.links.filter((id) => index.byId.has(id))).size],
              ['Links in', index.incoming.get(subject.id)?.length ?? 0],
              ['Sections', subject.sections.length],
              ['Vault', vault.name],
              ['Graph', vault.notes.length <= LIST_CAP ? cap : plural(vault.notes.length, 'note')],
            ]}
          />
          <Meta>Read-only properties.{sample ? ' Example data.' : ''}</Meta>
        </Panel>
        {wide ? null : care}
      </>
    ),
  };

  const asks = pending?.off ? null : pending?.change;
  const pendingNote = asks ? index.byId.get(asks.note) : undefined;
  return (
    <div ref={root} className={styles.frame}>
      <div
        className={styles.deck}
        inert={pending !== null}
        data-wide={wide || undefined}
        data-pane={pane}
      >
        <TrailBar
          index={index}
          steps={steps}
          open={isOpen}
          back={actions.previous}
          goTo={actions.goTo}
        />

        <div className={styles.side} data-side="left">
          {askPanel}
          {paneContent[pane]}
          {wide && pane !== 'search' ? (
            <TopicPanel index={index} source={source} limit={limit} />
          ) : null}
        </div>

        <Panel
          hero
          title={`Map of ${vault.name.toLowerCase()}`}
          source={source}
          className={styles.hero}
        >
          <div className={styles.legend}>
            <ul>
              <li>
                <Mark kind="checked" /> {plural(vault.notes.length, 'note')},{' '}
                {plural(index.linkCount, 'link')}
              </li>
              <li data-tone="wait">
                <Mark kind="stale" />{' '}
                {index.undated === vault.notes.length
                  ? 'UNKNOWN'
                  : stale.length.toLocaleString('en-US')}{' '}
                to check
              </li>
              {index.undated ? (
                <li>
                  <Mark kind="undated" /> {index.undated.toLocaleString('en-US')} undated
                </li>
              ) : null}
              <li>
                <Mark kind="decision" /> {plural(index.decisions.length, 'decision')}
              </li>
              <li>
                <Mark kind="loose" /> {index.orphans.length} without links
              </li>
            </ul>
          </div>
          <div className={styles.view} data-map-view="">
            <KnowledgeMap
              ref={map}
              index={index}
              places={places}
              limit={limit}
              chosen={openId}
              trail={trailIds}
              hits={hits}
              onOpen={(id) => openNote({ id, via: 'map' })}
            />
            <div className={styles.tools} data-over-map="">
              {typed ? (
                <Btn action={actions.clear} data-testid="knowledge-clear">
                  {plural(answer.hits.length, 'match', 'matches')} · Clear
                </Btn>
              ) : null}
              <Btn icon action={actions.zoomOut} aria-label="Zoom out">
                −
              </Btn>
              <Btn icon action={actions.zoomIn} aria-label="Zoom in">
                +
              </Btn>
              <Btn action={actions.fit}>Whole map</Btn>
            </div>
            <p className={styles.key} data-over-map="">
              <svg viewBox="0 0 16 10" aria-hidden="true">
                <path d="M1 5c0-3 4-4 7-4s7 1 7 4-4 4-7 4-7-1-7-4zM5 5c0-1 1-2 3-2s3 1 3 2-1 2-3 2-3-1-3-2z" />
              </svg>
              higher ground, more notes
            </p>
          </div>
          <Timeline index={index} action={actions.open} chosen={openId} />
        </Panel>

        <div className={styles.side} data-side="right">
          {note ? (
            <Reader
              key={note.id}
              index={index}
              source={source}
              note={note}
              limit={limit}
              actions={actions}
              message={
                outcome?.note === note.id ? (
                  <p role="status" className={styles.outcome} data-testid="knowledge-write-result">
                    <StateChip tone={outcome.tone}>{outcome.text}</StateChip>
                  </p>
                ) : null
              }
            />
          ) : (
            <Panel
              title="Start here"
              source={source}
              className={styles.fill}
              data-testid="knowledge-start"
            >
              <Meta>No note is open. These have the most links.</Meta>
              <NoteList
                label="Notes with the most links"
                via="list"
                action={actions.open}
                rows={rowsOf(
                  index,
                  vault.notes.map((item) => item.id),
                  limit,
                ).slice(0, 18)}
              />
            </Panel>
          )}
          {sourcePanel}
        </div>

        {wide ? (
          <div className={styles.side} data-side="care">
            {care}
          </div>
        ) : null}
      </div>
      <div ref={confirmBox} className={styles.confirm} hidden={pending === null}>
        <Dialog
          id="knowledge-confirm"
          testId="knowledge-confirm"
          open={pending !== null}
          onClose={() => setPending(null)}
          title={
            pending?.off
              ? 'This change is off'
              : asks?.kind === 'link'
                ? 'Add this link?'
                : 'Mark this note as checked?'
          }
          footer={
            <>
              <Btn action={actions.cancel} data-testid="knowledge-confirm-no">
                {pending?.off ? 'Close' : 'Leave it'}
              </Btn>
              {pendingNote ? (
                <Btn variant="chosen" action={actions.confirm} data-testid="knowledge-confirm-yes">
                  {sample ? 'Change the sample' : `Write to ${pendingNote.origin}`}
                </Btn>
              ) : null}
            </>
          }
        >
          {pending?.off ? (
            <div role="alert">
              <KeyValue rows={[['Note', pending.title]]} />
              <p className={styles.confirmNote}>
                <StateChip tone="wait">{pending.off}</StateChip>
              </p>
              <p className={styles.confirmNote}>This changed just now. Nothing was sent.</p>
            </div>
          ) : null}
          {asks && pendingNote ? (
            <>
              <KeyValue
                rows={[
                  ['Note', pendingNote.title],
                  ...(asks.kind === 'check'
                    ? ([
                        ['Checked, now', pendingNote.checked ?? 'not known'],
                        ['Checked, after', asks.on],
                      ] as const)
                    : ([['New link to', title(asks.to)]] as const)),
                  [
                    'Goes to',
                    sample
                      ? 'this sample, in this window'
                      : `${pendingNote.origin}, through the hub`,
                  ],
                ]}
              />
              <p className={styles.confirmNote}>
                {sample
                  ? 'This is sample data. Nothing is sent, and a reload brings the old state back.'
                  : 'One note is changed. Nothing else is touched.'}
              </p>
            </>
          ) : null}
        </Dialog>
      </div>
    </div>
  );
}
