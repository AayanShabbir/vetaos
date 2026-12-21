import {
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  resolveStationReadState,
  type StationDataState,
  type StationReadState,
} from '../../../components/StationReadout';
import { StationContext } from '../../../shell/useStation';
import '../../../tokens/v4r4-dark.css';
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

function RulesBlock() {
  return (
    <div className={styles.rulesBlock} data-testid="g11-rules">
      <p className={styles.eyebrow}>Rules</p>
      <ul className={styles.ruleList}>
        <li>Render or retry never publishes.</li>
        <li>No publishing on render or retry.</li>
        <li>Source licence, destination and storage are owner approvals.</li>
        <li>Export for publication is approved separately by hash, platform, account and caption.</li>
        <li>Render replay needs explicit consent.</li>
      </ul>
    </div>
  );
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
  const [selectionResolved, setSelectionResolved] = useState(resolved);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<Array<{ el: HTMLElement; top: number }>>([]);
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
  }

  const selectedPoint =
    EXAMPLE_POINTS.find((point) => point.id === selectedPointId) ?? EXAMPLE_POINTS[0]!;
  const selectedCaption =
    EXAMPLE_CAPTIONS.find((caption) => caption.id === selectedCaptionId) ?? EXAMPLE_CAPTIONS[0]!;

  useEffect(() => {
    if (view === 'draft') backRef.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    if (view === 'project' && selectionKept) {
      for (const { el, top } of scrollRef.current) el.scrollTop = top;
      scrollRef.current = [];
      pointRefs.current[selectedPointId]?.focus({ preventScroll: true });
    }
  }, [view, selectionKept, selectedPointId]);

  const backToProject = () => {
    setView('project');
    setSelectionKept(true);
  };

  const openExampleDraft = () => {
    const entries: Array<{ el: HTMLElement; top: number }> = [];
    for (let el: HTMLElement | null = rootRef.current; el; el = el.parentElement) {
      entries.push({ el, top: el.scrollTop });
    }
    scrollRef.current = entries;
    setSelectionKept(false);
    setView('draft');
  };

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

  const nextIndexFor = (key: string, index: number, length: number): number | null => {
    if (key === 'ArrowDown') return Math.min(index + 1, length - 1);
    if (key === 'ArrowUp') return Math.max(index - 1, 0);
    if (key === 'Home') return 0;
    if (key === 'End') return length - 1;
    return null;
  };

  const handlePointKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex = nextIndexFor(event.key, index, EXAMPLE_POINTS.length);
    if (nextIndex !== null) {
      event.preventDefault();
      const next = EXAMPLE_POINTS[nextIndex];
      if (!next) return;
      setSelectedPointId(next.id);
      setSelectionKept(false);
      pointRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const point = EXAMPLE_POINTS[index];
      if (!point) return;
      setSelectedPointId(point.id);
      setSelectionKept(false);
    }
  };

  const handleCaptionKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex = nextIndexFor(event.key, index, EXAMPLE_CAPTIONS.length);
    if (nextIndex !== null) {
      event.preventDefault();
      const next = EXAMPLE_CAPTIONS[nextIndex];
      if (!next) return;
      setSelectedCaptionId(next.id);
      captionRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const caption = EXAMPLE_CAPTIONS[index];
      if (!caption) return;
      setSelectedCaptionId(caption.id);
    }
  };

  const openSettings = () => {
    station?.selectStation('settings');
  };

  const closeButton = onClose ? (
    <button type="button" className={styles.plainBtn} onClick={onClose}>
      Close Clipping
    </button>
  ) : null;

  return (
    <div ref={rootRef} className={styles.root} data-testid="g11-clipping">
      <header className={styles.header}>
        <div className={styles.headingBlock}>
          {dataState === null && view === 'draft' ? (
            <button
              ref={backRef}
              type="button"
              className={styles.plainBtn}
              data-testid="g11-back-draft"
              onClick={backToProject}
            >
              <span aria-hidden="true">←</span> Back to project
            </button>
          ) : null}
          <p className={styles.eyebrow}>Life · Pinned project</p>
          <h2 className={styles.title}>Clipping</h2>
          <p className={styles.metaLine}>{copy.meta}</p>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.chip} data-testid="g11-provenance">
            {copy.provenance}
          </span>
          <span className={styles.chip}>Design target, not implemented</span>
          <span className={styles.chip}>Read-only</span>
          {closeButton}
        </div>
      </header>

      <p className={styles.route}>
        {dataState === 'denied'
          ? 'Route Life › Clipping · Source simulated example'
          : 'Route Life › Clipping · Source Example data'}
      </p>

      {dataState !== null ? (
        <div className={styles.stateWrap}>
          <div
            className={styles.stateCard}
            data-testid="g11-state"
            data-state={dataState}
            role={dataState === 'denied' ? 'alert' : 'status'}
          >
            <h3 className={styles.answerTitle}>{copy.heading}</h3>
            <p className={styles.metaLine}>{copy.meta}</p>
            <p className={styles.bodyCopy}>{copy.body}</p>
            <p className={styles.note} data-testid="g11-state-source">
              {`Simulated example ${dataState} state · not a live source or permission result`}
            </p>
            {dataState === 'unavailable' ? (
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.plainBtn}
                  data-testid="g11-recheck"
                  disabled
                  aria-describedby="g11-recheck-reason"
                >
                  Recheck source
                </button>
                <p className={styles.note} id="g11-recheck-reason" data-testid="g11-recheck-reason">
                  {NO_PROBE_REASON}
                </p>
              </div>
            ) : null}
            {dataState === 'denied' ? (
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  data-testid="g11-open-settings"
                  onClick={openSettings}
                >
                  Open Settings
                </button>
                <p className={styles.note}>Opens Settings · no permission change.</p>
              </div>
            ) : null}
          </div>
          <p className={styles.footerNote}>{copy.footer}</p>
        </div>
      ) : view === 'project' ? (
        <div className={styles.body}>
          <section className={styles.workPanel} aria-label="Work area" data-testid="g11-work">
            <header className={styles.panelHead}>
              <h3 className={styles.panelTitle}>Project clip</h3>
              <span className={styles.chip}>Example data</span>
            </header>

            <div className={styles.placeholder} data-testid="g11-placeholder">
              <span className={styles.placeholderTag}>Placeholder · clip work area</span>
              <p className={styles.placeholderTitle}>No footage - Example data</p>
              <p className={styles.placeholderCopy}>
                Placeholder frame. No footage is captured, rendered or shown here.
              </p>
              <p className={styles.placeholderNote}>Not a clip · no media is loaded</p>
            </div>

            <div className={styles.sectionBlock}>
              <p className={styles.eyebrow}>In and out points · Example data</p>
              <ul className={styles.rows} aria-label="In and out points - Example data">
                {EXAMPLE_POINTS.map((point, index) => {
                  const isSelected = point.id === selectedPointId;
                  return (
                    <li key={point.id}>
                      <button
                        type="button"
                        ref={(element) => {
                          pointRefs.current[point.id] = element;
                        }}
                        className={`${styles.rowBtn} ${isSelected ? styles.rowBtnSelected : ''}`}
                        data-testid={`g11-point-${point.id}`}
                        tabIndex={isSelected ? 0 : -1}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedPointId(point.id);
                          setSelectionKept(false);
                        }}
                        onKeyDown={(event) => handlePointKeyDown(event, index)}
                      >
                        <span className={styles.rowTitle}>{point.label}</span>
                        <span className={styles.rowMain}>{`${point.short} · ${point.time}`}</span>
                        <span className={styles.rowMeta}>Example data · Read-only</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {selectionKept ? (
              <p className={styles.note} data-testid="g11-selection-kept">
                {`Selection kept · Focus returns to ${selectedPoint.label} ${selectedPoint.time}. Scroll position unchanged.`}
              </p>
            ) : null}
            <span
              className={styles.srOnly}
              data-testid="g11-live"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {selectionKept
                ? `Selection kept. Focus returns to ${selectedPoint.label} ${selectedPoint.time}. Scroll position unchanged.`
                : ''}
            </span>
          </section>

          <section className={styles.sidePanel} aria-label="Rights" data-testid="g11-rights">
            <header className={styles.panelHead}>
              <h3 className={styles.panelTitle}>Rights</h3>
              <span className={styles.chip}>Owner approvals</span>
            </header>
            <p className={styles.answerTitle}>Rights · Owner approvals</p>
            <p className={styles.metaLine}>
              Source licence, destination and storage are owner approvals.
            </p>
            <p className={styles.note} data-testid="g11-selection">
              {`Selected · ${selectedPoint.label} ${selectedPoint.time} · Example data`}
            </p>
            <dl className={styles.kv}>
              <div>
                <dt>Source licence</dt>
                <dd>Owner approval</dd>
              </div>
              <div>
                <dt>Destination</dt>
                <dd>Owner approval</dd>
              </div>
              <div>
                <dt>Storage</dt>
                <dd>Owner approval</dd>
              </div>
              <div>
                <dt>Publishing</dt>
                <dd>Never from render or retry</dd>
              </div>
            </dl>
            <RulesBlock />
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primaryBtn}
                data-testid="g11-open-draft"
                onClick={openExampleDraft}
              >
                Open example draft
              </button>
              <p className={styles.note}>
                Shows an example draft in this dialog, not an Engine draft. Nothing renders or
                publishes.
              </p>
            </div>
            <p className={styles.footerNote}>{copy.footer}</p>
          </section>
        </div>
      ) : (
        <div className={styles.body}>
          <section className={styles.workPanel} aria-label="Preview" data-testid="g11-work">
            <header className={styles.panelHead}>
              <h3 className={styles.panelTitle}>Preview</h3>
              <span className={styles.chip}>Example data</span>
            </header>

            <div className={styles.placeholder} data-testid="g11-placeholder">
              <span className={styles.placeholderTag}>Placeholder · preview</span>
              <p className={styles.placeholderTitle}>No footage - Example data</p>
              <p className={styles.placeholderCopy}>
                Placeholder frame. No footage is captured, rendered or shown here.
              </p>
              <p className={styles.placeholderNote}>Not a clip · no media is loaded</p>
            </div>

            <div className={styles.sectionBlock}>
              <p className={styles.eyebrow}>Captions · Example data</p>
              <ul className={styles.rows} aria-label="Captions - Example data">
                {EXAMPLE_CAPTIONS.map((caption, index) => {
                  const isSelected = caption.id === selectedCaptionId;
                  return (
                    <li key={caption.id}>
                      <button
                        type="button"
                        ref={(element) => {
                          captionRefs.current[caption.id] = element;
                        }}
                        className={`${styles.rowBtn} ${isSelected ? styles.rowBtnSelected : ''}`}
                        data-testid={`g11-caption-${caption.id}`}
                        tabIndex={isSelected ? 0 : -1}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => setSelectedCaptionId(caption.id)}
                        onKeyDown={(event) => handleCaptionKeyDown(event, index)}
                      >
                        <span className={styles.rowTitle}>{caption.label}</span>
                        <span className={styles.rowMain}>{caption.time}</span>
                        <span className={styles.rowMeta}>Example data</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <p className={styles.note} data-testid="g11-named-draft">
              {`Named draft · ${EXAMPLE_DRAFT} · Example data`}
            </p>
            <p className={styles.note}>
              If interrupted, the partial is kept and the outcome is shown as unknown. Nothing
              publishes.
            </p>
          </section>

          <section
            className={styles.sidePanel}
            aria-label="Review queue"
            data-testid="g11-review"
          >
            <header className={styles.panelHead}>
              <h3 className={styles.panelTitle}>Review queue</h3>
              <span className={styles.chip}>2 open items</span>
            </header>
            <p className={styles.answerTitle}>Review queue</p>
            <p className={styles.metaLine}>2 open items · Example data</p>
            <p className={styles.note} data-testid="g11-selection">
              {`Selected · ${selectedCaption.label} ${selectedCaption.time} · Example data`}
            </p>
            <ul className={styles.reviewList} aria-label="Review items - Example data">
              <li className={styles.reviewItem}>Caption 2 · Check wording · Open</li>
              <li className={styles.reviewItem}>Source licence · Owner approval · Waiting</li>
            </ul>
            <dl className={styles.kv}>
              <div>
                <dt>Output</dt>
                <dd>Private draft only</dd>
              </div>
              <div>
                <dt>Captions</dt>
                <dd>4 · Example data</dd>
              </div>
              <div>
                <dt>Review queue</dt>
                <dd>2 open items</dd>
              </div>
              <div>
                <dt>Publishing</dt>
                <dd>Never on render or retry</dd>
              </div>
            </dl>

            <div className={styles.renderBlock} data-testid="g11-render-block">
              <p className={styles.eyebrow}>Render and export · Example data</p>
              <p className={styles.answerTitle}>Interrupted · Partial kept</p>
              <p className={styles.metaLine}>Outcome unknown · Not confirmed</p>
              <p className={styles.bodyCopy}>
                The render stopped before confirmation. Nothing is shown as finished and nothing
                is published. The outcome is unknown until the resumed render returns.
              </p>
              <p className={styles.note} data-testid="g11-consent-warning">
                {`Render replay needs explicit consent. Resuming replays from ${EXAMPLE_DRAFT} and keeps the partial.`}
              </p>
              <dl className={styles.kv}>
                <div>
                  <dt>File hash</dt>
                  <dd>Example hash · bound to Example data</dd>
                </div>
                <div>
                  <dt>Platform</dt>
                  <dd>Example platform · owner approved</dd>
                </div>
                <div>
                  <dt>Account</dt>
                  <dd>Example account · owner approved</dd>
                </div>
                <div>
                  <dt>Caption</dt>
                  <dd>Example caption · owner approved</dd>
                </div>
              </dl>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.plainBtn}
                  data-testid="g11-render-draft"
                  disabled
                  aria-describedby="g11-action-reason"
                >
                  Render draft
                </button>
                <p className={styles.note}>Renders a private draft on this Mac. Never publishes.</p>
                <button
                  type="button"
                  className={styles.plainBtn}
                  data-testid="g11-resume"
                  disabled
                  aria-describedby="g11-action-reason"
                >
                  {`Resume from ${EXAMPLE_DRAFT}`}
                </button>
                <p className={styles.note}>
                  Replays from the named draft; the partial stays. Never publishes.
                </p>
                <button
                  type="button"
                  className={styles.plainBtn}
                  data-testid="g11-save-copy"
                  disabled
                  aria-describedby="g11-action-reason"
                >
                  Save copy to this Mac
                </button>
                <p className={styles.note}>Saves one copy to this Mac. Never publishes.</p>
                <button
                  type="button"
                  className={styles.plainBtn}
                  data-testid="g11-export-approval"
                  disabled
                  aria-describedby="g11-action-reason"
                >
                  Open export approval
                </button>
                <p className={styles.note}>
                  Opens one approval bound to this hash, platform, account and caption. Never
                  publishes here.
                </p>
                <p className={styles.note} id="g11-action-reason" data-testid="g11-action-reason">
                  {NO_TRANSPORT_REASON}
                </p>
              </div>
            </div>

            <RulesBlock />
            <p className={styles.footerNote}>{copy.footer}</p>
          </section>
        </div>
      )}
    </div>
  );
}
