import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from 'react';
import { pressAction, type NamedAction } from '../../../actions/namedActions';
import { BigNumber, Panel, type Source } from '../../../components/deck';
import { Btn, Meta, Row, RowList, StateChip } from '../../../components/kit/kit';
import {
  resolveStationReadState,
  type StationDataState,
  type StationReadState,
} from '../../../components/StationReadout';
import { StationContext } from '../../../shell/useStation';
import { Bay, BayState, Facts, OpenSettings, Recheck, Viewfinder } from '../workshop/bay/Bay';
import { pressProps, useActions } from '../workshop/bay/useActions';
import { ExportQueue } from './ExportQueue';
import { FilmStrip } from './FilmStrip';
import { LENGTH } from './samples';
import { clock, secondsOf } from './time';
import styles from './G11ClippingExample.module.css';

export interface G11ClippingExampleProps {
  /** Read state override for tests. Shipped view default shows the labelled example project. */
  readState?: StationReadState;
  onClose?: () => void;
}

interface PointRow {
  id: string;
  label: string;
  short: string;
  time: string;
}

interface CaptionRow {
  id: string;
  label: string;
  time: string;
}

// Example fixtures only. No clip, caption, draft, timestamp or count is a live claim.
const EXAMPLE_POINTS: readonly PointRow[] = [
  { id: 'in', label: 'In point', short: 'In', time: '00:12' },
  { id: 'out', label: 'Out point', short: 'Out', time: '01:48' },
];

const EXAMPLE_CAPTIONS: readonly CaptionRow[] = [
  { id: '1', label: 'Caption 1', time: '00:12' },
  { id: '2', label: 'Caption 2', time: '00:48' },
  { id: '3', label: 'Caption 3', time: '01:20' },
  { id: '4', label: 'Caption 4', time: '01:44' },
];

const EXAMPLE_DRAFT = 'Draft · Coastal cut v3';
const NO_TRANSPORT_REASON = 'Unavailable · no render or export transport exists in this build.';
const NO_PROBE_REASON = 'Disabled · no source probe exists in this build.';

interface StateCopy {
  provenance: string;
  heading: string;
  meta: string;
  body: string;
  footer: string;
}

const STATE_COPY: Record<StationDataState, StateCopy> = {
  empty: {
    provenance: 'Empty · simulated example',
    heading: 'Empty · No clips yet',
    meta: '0 clips · Example data',
    body: 'Zero clips is a result, not a failure. No clip, caption or draft is shown.',
    footer: 'Design target, not implemented · Example data',
  },
  unavailable: {
    provenance: 'Unavailable · simulated example',
    heading: 'Unavailable · Source unreadable',
    meta: 'Unavailable is not empty.',
    body: 'The source was not read in this simulated example. No content is invented to fill the gap.',
    footer: 'Design target, not implemented · Example data',
  },
  denied: {
    provenance: 'Denied · simulated example',
    heading: 'Denied · Cache cleared',
    meta: 'No cache on denial.',
    body: 'Cached rows are cleared and no cached draft is replayed.',
    footer: 'Design target, not implemented · Simulated example',
  },
};

const LOCAL_COPY: StateCopy = {
  provenance: 'Example data · Not live / Not probed',
  heading: 'Clipping',
  meta: 'Rights and in/out points beside a labelled placeholder.',
  body: 'Example fixture only. No footage is loaded and nothing renders or publishes.',
  footer: 'Design target, not implemented · Example data',
};

const SAMPLE: Source = { state: 'sample', asOf: null };
const NO_FOOTAGE: Source = {
  state: 'unknown',
  asOf: null,
  reason: 'no source file is read in this build',
};
const NO_TRANSPORT: Source = {
  state: 'unknown',
  asOf: null,
  reason: 'the outcome of the last render was not reported',
};

type PointTimes = { in: number; out: number };

const EXAMPLE_TIMES: PointTimes = {
  in: secondsOf(EXAMPLE_POINTS[0]!.time),
  out: secondsOf(EXAMPLE_POINTS[1]!.time),
};
const CAPTION_MARKS = EXAMPLE_CAPTIONS.map((caption) => ({
  id: caption.id,
  label: caption.label,
  at: secondsOf(caption.time),
}));
/** Where the play position stands at first: caption 2, inside the clip. */
const OPENING = CAPTION_MARKS[1]!.at;

function RulesBlock() {
  return (
    <div className={styles.rules} data-testid="g11-rules">
      <p className={styles.strong}>Rules</p>
      <ul>
        <li>Render or retry never publishes.</li>
        <li>No publishing on render or retry.</li>
        <li>Source licence, destination and storage are owner approvals.</li>
        <li>Export for publication is approved separately by hash, platform, account and caption.</li>
        <li>Render replay needs explicit consent.</li>
      </ul>
    </div>
  );
}

function nextIndexFor(key: string, index: number, length: number): number | null {
  if (key === 'ArrowDown') return Math.min(index + 1, length - 1);
  if (key === 'ArrowUp') return Math.max(index - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return null;
}

interface Scrolled {
  el: HTMLElement;
  top: number;
}

/** How far an element and everything around it is scrolled. */
function readScroll(from: HTMLElement | null): Scrolled[] {
  const entries: Scrolled[] = [];
  for (let el = from; el; el = el.parentElement) entries.push({ el, top: el.scrollTop });
  return entries;
}

function putScrollBack(entries: readonly Scrolled[]) {
  for (const { el, top } of entries) el.scrollTop = top;
}

/** I and O belong to the bay, but not while someone types or holds another key. */
function pointKey(event: KeyboardEvent): string | null {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing || event.repeat) return null;
  if (event.defaultPrevented) return null;
  const { target } = event;
  if (target instanceof HTMLElement) {
    if (target.isContentEditable || target.closest('input, textarea, select')) return null;
  }
  const key = event.key.toLowerCase();
  return key === 'i' ? 'clipping.setIn' : key === 'o' ? 'clipping.setOut' : null;
}

export function G11ClippingExample({ readState, onClose }: G11ClippingExampleProps) {
  const station = useContext(StationContext);
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const copy = dataState ? STATE_COPY[dataState] : LOCAL_COPY;
  const [view, setView] = useState<'project' | 'draft'>('project');
  const [selectedPointId, setSelectedPointId] = useState(EXAMPLE_POINTS[0]!.id);
  const [selectedCaptionId, setSelectedCaptionId] = useState(EXAMPLE_CAPTIONS[0]!.id);
  const [selectionKept, setSelectionKept] = useState(false);
  const [times, setTimes] = useState(EXAMPLE_TIMES);
  const [at, setAt] = useState(OPENING);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [selectionResolved, setSelectionResolved] = useState(resolved);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  /** How far each layer was scrolled when the draft opened. */
  const [scrolled, setScrolled] = useState<readonly Scrolled[]>([]);
  const pointRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const captionRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const backRef = useRef<HTMLButtonElement>(null);

  // Reset on read-state change so denial or unavailable keeps no selection or draft view.
  if (selectionResolved !== resolved) {
    setSelectionResolved(resolved);
    setView('project');
    setSelectedPointId(EXAMPLE_POINTS[0]!.id);
    setSelectedCaptionId(EXAMPLE_CAPTIONS[0]!.id);
    setSelectionKept(false);
    setTimes(EXAMPLE_TIMES);
    setAt(OPENING);
    setRefusal(null);
  }

  const timeOf = (id: string) => (id === 'out' ? times.out : times.in);
  const moved = times.in !== EXAMPLE_TIMES.in || times.out !== EXAMPLE_TIMES.out;
  const selectedPoint =
    EXAMPLE_POINTS.find((point) => point.id === selectedPointId) ?? EXAMPLE_POINTS[0]!;
  const selectedTime = clock(timeOf(selectedPoint.id));
  const selectedCaption =
    EXAMPLE_CAPTIONS.find((caption) => caption.id === selectedCaptionId) ?? EXAMPLE_CAPTIONS[0]!;

  useEffect(() => {
    if (view === 'draft') backRef.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    if (view === 'project' && selectionKept) {
      putScrollBack(scrolled);
      pointRefs.current[selectedPointId]?.focus({ preventScroll: true });
    }
  }, [view, selectionKept, selectedPointId, scrolled]);

  const cutting = dataState === null && view === 'project';

  const actions = useMemo(() => {
    const notCutting = cutting ? null : 'Go back to the project to change the clip.';
    const choosePoint: NamedAction = {
      name: 'clipping.choosePoint',
      label: (id) => `Choose the ${id === 'out' ? 'out' : 'in'} point`,
      blocked: (id) => notCutting ?? (id === 'in' || id === 'out' ? null : 'Say in or out.'),
      run: (id) => {
        setSelectedPointId(id);
        setSelectionKept(false);
      },
    };
    const setIn: NamedAction = {
      name: 'clipping.setIn',
      label: () => `Set the in point to ${clock(at)}. Nothing is saved`,
      blocked: () => notCutting ?? (at < times.out ? null : 'The in point has to be before the out point.'),
      run: () => {
        setTimes((old) => ({ ...old, in: at }));
        setRefusal(null);
        setSelectedPointId('in');
        setSelectionKept(false);
      },
    };
    const setOut: NamedAction = {
      name: 'clipping.setOut',
      label: () => `Set the out point to ${clock(at)}. Nothing is saved`,
      blocked: () => notCutting ?? (at > times.in ? null : 'The out point has to be after the in point.'),
      run: () => {
        setTimes((old) => ({ ...old, out: at }));
        setRefusal(null);
        setSelectedPointId('out');
        setSelectionKept(false);
      },
    };
    const resetPoints: NamedAction = {
      name: 'clipping.resetPoints',
      label: () => 'Put the in and out points back where the example has them',
      blocked: () => notCutting ?? (moved ? null : 'Both points are where the example has them.'),
      run: () => {
        setTimes(EXAMPLE_TIMES);
        setRefusal(null);
        setSelectionKept(false);
      },
    };
    const chooseCaption: NamedAction = {
      name: 'clipping.chooseCaption',
      label: (id) => `Choose caption ${id}`,
      blocked: (id) => {
        if (dataState !== null || view !== 'draft') return 'Open the example draft first.';
        return CAPTION_MARKS.some((caption) => caption.id === id) ? null : 'There is no such caption.';
      },
      run: (id) => {
        setSelectedCaptionId(id);
        setAt(CAPTION_MARKS.find((caption) => caption.id === id)!.at);
      },
    };
    const openDraft: NamedAction = {
      name: 'clipping.openDraft',
      label: () => 'Open the example draft. Nothing renders or publishes',
      blocked: () => notCutting,
      run: () => {
        setScrolled(readScroll(root));
        setSelectionKept(false);
        setView('draft');
      },
    };
    const back: NamedAction = {
      name: 'clipping.back',
      label: () => 'Go back to the project',
      blocked: () => (view === 'draft' ? null : 'The project is open already.'),
      run: () => {
        setView('project');
        setSelectionKept(true);
      },
    };
    const openSettings: NamedAction = {
      name: 'clipping.openSettings',
      label: () => 'Open Settings. No permission changes',
      run: () => station?.selectStation('settings'),
    };
    const close: NamedAction = {
      name: 'clipping.close',
      label: () => 'Close Clipping',
      blocked: () => (onClose ? null : 'Clipping is not open over another screen.'),
      run: () => onClose?.(),
    };
    return { choosePoint, setIn, setOut, resetPoints, chooseCaption, openDraft, back, openSettings, close };
  }, [cutting, dataState, view, at, times, moved, root, station, onClose]);
  useActions(useMemo(() => Object.values(actions), [actions]));

  useEffect(() => {
    if (!cutting) return;
    const onKey = (event: KeyboardEvent) => {
      const name = pointKey(event);
      if (!name) return;
      event.preventDefault();
      const result = pressAction(name);
      setRefusal(result.ok ? null : result.reason);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cutting]);

  useEffect(() => {
    if (view !== 'draft') return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setView('project');
      setSelectionKept(true);
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [view]);

  /** A blocked button drops its press. Say here why, in words, and not only in its tooltip. */
  const explain = (event: MouseEvent<HTMLElement>) => {
    const name = (event.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action;
    const action = [actions.setIn, actions.setOut, actions.resetPoints].find((item) => item.name === name);
    if (action) setRefusal(action.blocked?.('') ?? null);
  };

  const moveTo = (second: number) => {
    setAt(second);
    setRefusal(null);
  };

  const handlePointKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const point = EXAMPLE_POINTS[index]!;
    const nextIndex = nextIndexFor(event.key, index, EXAMPLE_POINTS.length);
    if (nextIndex !== null) {
      event.preventDefault();
      const next = EXAMPLE_POINTS[nextIndex]!;
      setSelectedPointId(next.id);
      setSelectionKept(false);
      pointRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const by = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 5 : 1);
      setSelectionKept(false);
      setRefusal(null);
      setTimes((old) =>
        point.id === 'out'
          ? { ...old, out: Math.min(LENGTH, Math.max(old.in + 1, old.out + by)) }
          : { ...old, in: Math.max(0, Math.min(old.out - 1, old.in + by)) },
      );
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelectedPointId(point.id);
      setSelectionKept(false);
    }
  };

  const handleCaptionKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = nextIndexFor(event.key, index, EXAMPLE_CAPTIONS.length);
    if (nextIndex !== null) {
      event.preventDefault();
      const next = CAPTION_MARKS[nextIndex]!;
      setSelectedCaptionId(next.id);
      setAt(next.at);
      captionRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelectedCaptionId(CAPTION_MARKS[index]!.id);
      setAt(CAPTION_MARKS[index]!.at);
    }
  };

  const bay = {
    ref: setRoot,
    title: 'Clipping',
    facts: [
      [
        'Life · Pinned project',
        dataState === 'denied'
          ? 'Route Life › Clipping · Source simulated example'
          : 'Route Life › Clipping · Source Example data',
      ],
      [
        <span key="provenance" data-testid="g11-provenance">
          {copy.provenance}
        </span>,
        'Design target, not implemented · Read-only',
      ],
    ] as const,
    tools: onClose ? <Btn action={actions.close}>Close Clipping</Btn> : null,
    'data-testid': 'g11-clipping',
  };

  if (dataState !== null) {
    return (
      <Bay {...bay}>
        <BayState
          state={dataState}
          title="Clipping"
          heading={copy.heading}
          source={SAMPLE}
          testId="g11-state"
          footer={copy.footer}
        >
          <p className={styles.strong}>{copy.meta}</p>
          <p>{copy.body}</p>
          <p data-testid="g11-state-source">
            {`Simulated example ${dataState} state · not a live source or permission result`}
          </p>
          {dataState === 'unavailable' ? (
            <Recheck label="Recheck source" testId="g11-recheck" reason={NO_PROBE_REASON} />
          ) : null}
          {dataState === 'denied' ? (
            <OpenSettings action={actions.openSettings} testId="g11-open-settings" />
          ) : null}
        </BayState>
      </Bay>
    );
  }

  const draft = view === 'draft';
  const film = (
    <FilmStrip
      points={[
        { id: 'in', label: 'In', at: draft ? EXAMPLE_TIMES.in : times.in },
        { id: 'out', label: 'Out', at: draft ? EXAMPLE_TIMES.out : times.out },
      ]}
      chosenPoint={draft ? null : selectedPointId}
      captions={CAPTION_MARKS}
      chosenCaption={draft ? selectedCaptionId : null}
      at={at}
      onMove={moveTo}
    />
  );
  const preview = (
    <Viewfinder
      testId="g11-placeholder"
      tag={draft ? 'Placeholder · preview' : 'Placeholder · clip work area'}
      title="No footage - Example data"
      copy="Placeholder frame. No footage is captured, rendered or shown here."
      note="Not a clip · no media is loaded"
    />
  );

  if (!draft) {
    return (
      <Bay {...bay}>
        <div className={styles.project}>
          <Panel
            hero
            title="Source on one clock · film, sound, captions"
            source={SAMPLE}
            className={styles.hero}
            headingLevel={3}
            data-testid="g11-work"
          >
            <div className={styles.answer}>
              <BigNumber label="Clip length" value={times.out - times.in} format={clock} />
              <p className={styles.of}>
                {`from ${clock(times.in)} to ${clock(times.out)}`}
                <br />
                {`of ${clock(LENGTH)} example source`}
              </p>
              <div className={styles.cut} onClick={explain}>
                <Btn action={actions.setIn} aria-keyshortcuts="I" data-testid="g11-set-in">
                  Set in <kbd aria-hidden="true">I</kbd>
                </Btn>
                <Btn action={actions.setOut} aria-keyshortcuts="O" data-testid="g11-set-out">
                  Set out <kbd aria-hidden="true">O</kbd>
                </Btn>
                <Btn action={actions.resetPoints} data-testid="g11-reset">
                  Reset
                </Btn>
              </div>
              <p className={styles.keys} role="status" data-testid="g11-note">
                {refusal ? (
                  <StateChip tone="wait">{refusal}</StateChip>
                ) : moved ? (
                  'Points moved on this screen only. Nothing is saved.'
                ) : (
                  '←→ 1 s · Shift 5 s · I in · O out'
                )}
              </p>
            </div>
            {film}
            <Meta>{`Drawn frames, not footage · one film hole is one second · ${copy.body}`}</Meta>
          </Panel>

          <div className={styles.column}>
          <Panel title="In and out points" source={SAMPLE} headingLevel={3}>
            <RowList aria-label="In and out points - Example data">
              {EXAMPLE_POINTS.map((point, index) => {
                const isSelected = point.id === selectedPointId;
                const time = timeOf(point.id);
                return (
                  <li key={point.id}>
                    <Row
                      ref={(element) => {
                        pointRefs.current[point.id] = element;
                      }}
                      data-testid={`g11-point-${point.id}`}
                      tabIndex={isSelected ? 0 : -1}
                      aria-current={isSelected ? 'true' : undefined}
                      selected={isSelected}
                      title={point.label}
                      trailing={`${point.short} · ${clock(time)}`}
                      meta={
                        time === EXAMPLE_TIMES[point.id as keyof PointTimes]
                          ? 'Example data · Read-only'
                          : 'Example data · moved here, not saved'
                      }
                      {...pressProps(actions.choosePoint, point.id)}
                      onKeyDown={(event) => handlePointKeyDown(event, index)}
                    />
                  </li>
                );
              })}
            </RowList>
            <p>↑↓ choose a point · ←→ move it 1 s, with Shift 5 s</p>
            {selectionKept ? (
              <p data-testid="g11-selection-kept">
                {`Selection kept · Focus returns to ${selectedPoint.label} ${selectedTime}. Scroll position unchanged.`}
              </p>
            ) : null}
            <span className="sr-only" data-testid="g11-live" role="status" aria-live="polite" aria-atomic="true">
              {selectionKept
                ? `Selection kept. Focus returns to ${selectedPoint.label} ${selectedTime}. Scroll position unchanged.`
                : ''}
            </span>
          </Panel>

          <Panel title="Picture" source={NO_FOOTAGE} className={styles.grow} headingLevel={3}>
            {preview}
          </Panel>
          </div>

          <Panel title="Export queue · Example data" source={SAMPLE} headingLevel={3}>
            <ExportQueue />
          </Panel>

          <Panel title="Rights · Owner approvals" source={SAMPLE} headingLevel={3} data-testid="g11-rights">
            <div className={styles.rights}>
              <div className={styles.stack}>
            <p data-testid="g11-selection">
              {`Selected · ${selectedPoint.label} ${selectedTime} · Example data`}
            </p>
            <Facts
              rows={[
                ['Source licence', 'Owner approval'],
                ['Destination', 'Owner approval'],
                ['Storage', 'Owner approval'],
                ['Publishing', 'Never from render or retry'],
              ]}
            />
            <div className={styles.open}>
              <Btn variant="chosen" action={actions.openDraft} data-testid="g11-open-draft">
                Open example draft
              </Btn>
              <p>
                Shows an example draft in this dialog, not an Engine draft. Nothing renders or publishes.
              </p>
            </div>
              </div>
              <RulesBlock />
            </div>
          </Panel>
        </div>
      </Bay>
    );
  }

  return (
    <Bay
      {...bay}
      lead={
        <Btn ref={backRef} action={actions.back} data-testid="g11-back-draft">
          <span aria-hidden="true">←</span> Back to project
        </Btn>
      }
    >
      <div className={styles.draft}>
        <Panel
          hero
          title={`${EXAMPLE_DRAFT} · film, sound, captions`}
          source={SAMPLE}
          className={styles.hero}
          headingLevel={3}
          data-testid="g11-work"
        >
          {film}
          <div className={styles.line}>
            <span data-testid="g11-named-draft">{`Named draft · ${EXAMPLE_DRAFT} · Example data`}</span>
            <Meta>
              If interrupted, the partial is kept and the outcome is shown as unknown. Nothing publishes.
            </Meta>
          </div>
        </Panel>

        <Panel title="Captions · Example data" source={SAMPLE} headingLevel={3}>
          <RowList aria-label="Captions - Example data">
            {EXAMPLE_CAPTIONS.map((caption, index) => {
              const isSelected = caption.id === selectedCaptionId;
              return (
                <li key={caption.id}>
                  <Row
                    ref={(element) => {
                      captionRefs.current[caption.id] = element;
                    }}
                    data-testid={`g11-caption-${caption.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    aria-current={isSelected ? 'true' : undefined}
                    selected={isSelected}
                    title={caption.label}
                    trailing={
                      <span className={styles.captionEnd}>
                        <span>Example data</span>
                        <span>{caption.time}</span>
                      </span>
                    }
                    {...pressProps(actions.chooseCaption, caption.id)}
                    onKeyDown={(event) => handleCaptionKeyDown(event, index)}
                  />
                </li>
              );
            })}
          </RowList>
          {preview}
        </Panel>

        <Panel title="Review queue" source={SAMPLE} headingLevel={3} data-testid="g11-review">
          <p className={styles.strong}>2 open items · Example data</p>
          <ul className={styles.review} aria-label="Review items - Example data">
            <li>
              <StateChip tone="wait">Caption 2 · Check wording · Open</StateChip>
            </li>
            <li>
              <StateChip tone="wait">Source licence · Owner approval · Waiting</StateChip>
            </li>
          </ul>
          <p data-testid="g11-selection">
            {`Selected · ${selectedCaption.label} ${selectedCaption.time} · Example data`}
          </p>
          <Facts
            rows={[
              ['Output', 'Private draft only'],
              ['Captions', '4 · Example data'],
              ['Review queue', '2 open items'],
              ['Publishing', 'Never on render or retry'],
            ]}
          />
          <RulesBlock />
        </Panel>

        <Panel
          title="Render and export · Example data"
          source={NO_TRANSPORT}
          className={styles.render}
          headingLevel={3}
          data-testid="g11-render-block"
        >
          <div className={styles.split}>
            <div className={styles.stack}>
              <div>
                <p>
                  <StateChip tone="wait">Interrupted · Partial kept</StateChip>
                </p>
                <p className={styles.strong}>Outcome unknown · Not confirmed</p>
              </div>
              <p>
                The render stopped before confirmation. Nothing is shown as finished and nothing is
                published. The outcome is unknown until the resumed render returns.
              </p>
              <p data-testid="g11-consent-warning">
                {`Render replay needs explicit consent. Resuming replays from ${EXAMPLE_DRAFT} and keeps the partial.`}
              </p>
              <Facts
                rows={[
                  ['File hash', 'Example hash · bound to Example data'],
                  ['Platform', 'Example platform · owner approved'],
                  ['Account', 'Example account · owner approved'],
                  ['Caption', 'Example caption · owner approved'],
                ]}
              />
            </div>
            <div className={styles.steps}>
              <p id="g11-action-reason" data-testid="g11-action-reason" className={styles.strong}>
                {NO_TRANSPORT_REASON}
              </p>
              {(
                [
                  ['g11-render-draft', 'Render draft', 'Renders a private draft on this Mac. Never publishes.'],
                  [
                    'g11-resume',
                    `Resume from ${EXAMPLE_DRAFT}`,
                    'Replays from the named draft; the partial stays. Never publishes.',
                  ],
                  ['g11-save-copy', 'Save copy to this Mac', 'Saves one copy to this Mac. Never publishes.'],
                  [
                    'g11-export-approval',
                    'Open export approval',
                    'Opens one approval bound to this hash, platform, account and caption. Never publishes here.',
                  ],
                ] as const
              ).map(([id, label, note]) => (
                <div key={id}>
                  <Btn data-testid={id} disabled aria-describedby="g11-action-reason">
                    {label}
                  </Btn>
                  <p>{note}</p>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      </div>
    </Bay>
  );
}
