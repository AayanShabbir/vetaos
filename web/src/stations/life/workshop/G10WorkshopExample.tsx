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
import styles from './G10WorkshopExample.module.css';

export interface G10WorkshopExampleProps {
  /** Read state override for tests. Shipped view default shows the labelled example resting state. */
  readState?: StationReadState;
  onOpenLive?: () => void;
  onClose?: () => void;
}

interface ExampleFrame {
  id: string;
  timeLabel: string;
}

// Example fixtures only. No frame, image, timestamp or count is a live claim.
const EXAMPLE_FRAMES: readonly ExampleFrame[] = [
  { id: '1402', timeLabel: '14:02' },
  { id: '1348', timeLabel: '13:48' },
  { id: '1220', timeLabel: '12:20' },
];

interface StateCopy {
  provenance: string;
  cameraChip: string;
  placeholderTitle: string;
  placeholderCopy: string;
  placeholderNote: string;
  heading: string;
  meta: string;
  body: string;
  footer: string;
}

const STATE_COPY: Record<StationDataState, StateCopy> = {
  empty: {
    provenance: 'Empty · simulated example',
    cameraChip: 'Empty',
    placeholderTitle: 'No live frame - Example data',
    placeholderCopy: 'Placeholder frame. No camera image is captured or shown here.',
    placeholderNote: 'Not a photo · no capture is stored or shown',
    heading: 'Empty · No saved frames',
    meta: '0 saved frames · Example data',
    body: 'The camera opened and closed with nothing captured. Zero frames are stored.',
    footer: 'Design target, not implemented · Example data',
  },
  unavailable: {
    provenance: 'Unavailable · simulated example',
    cameraChip: 'Unavailable',
    placeholderTitle: 'No live frame - Example data',
    placeholderCopy: 'The desktop capture bridge reports no camera in this simulated example. No frame is shown.',
    placeholderNote: 'Not a photo · no frame is substituted',
    heading: 'Unavailable · No capture device',
    meta: 'No device report is live',
    body: 'The desktop capture bridge reports no camera. No frame is shown.',
    footer: 'Design target, not implemented · Example data',
  },
  denied: {
    provenance: 'Denied · simulated example',
    cameraChip: 'Denied',
    placeholderTitle: 'No live frame - Permission denied',
    placeholderCopy:
      'Permission was denied in this simulated example. No frame is shown, and cached data is cleared.',
    placeholderNote: 'Not a photo · no cache or replay after denial',
    heading: 'Denied · Permission denied',
    meta: 'Nothing stored · No replay',
    body: 'No saved frames are shown. Cached data is cleared.',
    footer: 'Design target, not implemented · Simulated example',
  },
};

const LOCAL_COPY: StateCopy = {
  provenance: 'Example data · Not live / Not probed',
  cameraChip: 'Resting · Saved frame 14:02',
  placeholderTitle: 'No live frame - Example data',
  placeholderCopy: 'Placeholder frame. No camera image is captured or shown here.',
  placeholderNote: 'Not a photo · no capture is stored or shown',
  heading: 'Resting · Saved frame 14:02',
  meta: 'Last saved 14:02 · Example data',
  body: 'Example fixture only. No camera is open, no frame is shown, and nothing is saved.',
  footer: 'Design target, not implemented · Example data',
};

const NO_PROBE_REASON = 'Disabled · no device probe exists in this build.';

export function G10WorkshopExample({
  readState,
  onOpenLive,
  onClose,
}: G10WorkshopExampleProps) {
  const station = useContext(StationContext);
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const copy = dataState ? STATE_COPY[dataState] : LOCAL_COPY;
  const [selectedId, setSelectedId] = useState(EXAMPLE_FRAMES[0]!.id);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [selectionResolved, setSelectionResolved] = useState(resolved);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Reset on read-state change so denial or unavailable keeps no selection or detail.
  if (selectionResolved !== resolved) {
    setSelectionResolved(resolved);
    setSelectedId(EXAMPLE_FRAMES[0]!.id);
    setInspectedId(null);
  }

  const inspected = dataState
    ? null
    : (EXAMPLE_FRAMES.find((frame) => frame.id === inspectedId) ?? null);

  const closeDetail = () => {
    setInspectedId(null);
    rowRefs.current[selectedId]?.focus();
  };

  useEffect(() => {
    if (!inspectedId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setInspectedId(null);
      rowRefs.current[selectedId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [inspectedId, selectedId]);

  const handleRowKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault();
      const last = EXAMPLE_FRAMES.length - 1;
      const nextIndex =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowDown'
              ? Math.min(index + 1, last)
              : Math.max(index - 1, 0);
      const next = EXAMPLE_FRAMES[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      if (inspectedId) setInspectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const frame = EXAMPLE_FRAMES[index];
      if (!frame) return;
      setSelectedId(frame.id);
      setInspectedId(frame.id);
    }
  };

  const openSettings = () => {
    station?.selectStation('settings');
  };

  return (
    <div className={styles.root} data-testid="g10-workshop">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Life · Pinned project</p>
          <h2 className={styles.title}>Workshop</h2>
          <p className={styles.metaLine}>Camera fills the work area. The answer sits beside it.</p>
        </div>
        <div className={styles.headerMeta}>
          <span
            className={styles.chip}
            data-testid="g10-provenance"
            role="status"
            aria-live="polite"
          >
            {copy.provenance}
          </span>
          <span className={styles.chip}>Design target, not implemented</span>
          <span className={styles.chip}>Read-only</span>
          {onOpenLive ? (
            <button
              type="button"
              className={styles.primaryBtn}
              data-testid="workshop-view-live"
              onClick={onOpenLive}
            >
              Camera Workshop
            </button>
          ) : null}
          {onClose ? (
            <button type="button" className={styles.plainBtn} onClick={onClose}>
              Close Workshop
            </button>
          ) : null}
        </div>
      </header>

      <p className={styles.route}>
        {dataState === 'denied'
          ? 'Route Life › Workshop · Source simulated example'
          : 'Route Life › Workshop · Source Example data'}
      </p>

      <div className={styles.body}>
        <section
          className={styles.cameraPanel}
          aria-label="Camera work area"
          data-testid="g10-camera"
        >
          <header className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Camera</h3>
            <span className={styles.chip}>{copy.cameraChip}</span>
          </header>

          <div className={styles.placeholder} data-testid="g10-placeholder">
            <span className={styles.placeholderTag}>Placeholder · camera work area</span>
            <p className={styles.placeholderTitle}>{copy.placeholderTitle}</p>
            <p className={styles.placeholderCopy}>{copy.placeholderCopy}</p>
            <p className={styles.placeholderNote}>{copy.placeholderNote}</p>
          </div>

          <div className={styles.stopRow}>
            <button
              type="button"
              className={styles.stopBtn}
              data-testid="g10-stop"
              disabled
              aria-describedby="g10-stop-note"
            >
              <span aria-hidden="true">■</span> Stop
            </button>
            <div className={styles.indicatorBlock} data-testid="g10-indicator">
              <span className={styles.chip}>
                <span className={styles.dot} aria-hidden="true" /> Indicator off
              </span>
              <p className={styles.caption}>
                Indicator lamp beside Stop. On only while capturing.
              </p>
              <p className={styles.caption} id="g10-stop-note">
                No capture is active in this example view.
              </p>
            </div>
          </div>

          <div className={styles.shortcutRow} role="group" aria-label="Stop shortcuts">
            <span className={styles.caption}>Stop also works with</span>
            <kbd className={styles.keycap}>Esc</kbd>
            <kbd className={styles.keycap}>Voice “stop”</kbd>
            <kbd className={styles.keycap}>Spacebar</kbd>
          </div>

          <div className={styles.privacy} data-testid="g10-privacy">
            <p className={styles.eyebrow}>Privacy default</p>
            <p className={styles.privacyRule}>Never auto-starts · Never shares remotely</p>
            <p className={styles.bodyCopy}>No frames, no inference, no stored photos.</p>
            <p className={styles.caption}>Token or retention changes need owner approval.</p>
          </div>
        </section>

        <section className={styles.answerPanel} aria-label="Answer" data-testid="g10-answer">
          <header className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Answer</h3>
            <span className={styles.chip}>
              {dataState === 'denied' ? 'Simulated example' : 'Example data'}
            </span>
          </header>

          {dataState === null ? (
            <>
              <p className={styles.answerTitle}>{copy.heading}</p>
              <p className={styles.metaLine}>{copy.meta}</p>
              <p className={styles.bodyCopy}>{copy.body}</p>

              <ul className={styles.rows} aria-label="Saved frames - Example data">
                {EXAMPLE_FRAMES.map((frame, index) => {
                  const isSelected = frame.id === selectedId;
                  return (
                    <li key={frame.id}>
                      <button
                        type="button"
                        ref={(element) => {
                          rowRefs.current[frame.id] = element;
                        }}
                        className={`${styles.rowBtn} ${isSelected ? styles.rowBtnSelected : ''}`}
                        data-testid={`g10-row-${frame.id}`}
                        tabIndex={isSelected ? 0 : -1}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedId(frame.id);
                          setInspectedId(frame.id);
                        }}
                        onKeyDown={(event) => handleRowKeyDown(event, index)}
                      >
                        <span className={styles.rowTitle}>Saved frame</span>
                        <span className={styles.rowMain}>{`Answer · ${frame.timeLabel}`}</span>
                        <span className={styles.rowMeta}>Example data · Resting</span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {inspected ? (
                <div
                  className={styles.detail}
                  data-testid="g10-detail"
                  role="region"
                  aria-label="Saved frame detail"
                >
                  <h4 className={styles.detailTitle}>
                    {`Saved frame ${inspected.timeLabel} · Example data`}
                  </h4>
                  <dl className={styles.kv}>
                    <div>
                      <dt>Saved frame</dt>
                      <dd>{inspected.timeLabel}</dd>
                    </div>
                    <div>
                      <dt>State</dt>
                      <dd>Resting</dd>
                    </div>
                    <div>
                      <dt>Stored photos</dt>
                      <dd>None</dd>
                    </div>
                    <div>
                      <dt>Inference</dt>
                      <dd>Off</dd>
                    </div>
                    <div>
                      <dt>Remote share</dt>
                      <dd>Never</dd>
                    </div>
                    <div>
                      <dt>Content binding</dt>
                      <dd>{`Frame beside Stop at ${inspected.timeLabel}`}</dd>
                    </div>
                  </dl>
                  <p className={styles.note}>
                    Selection kept. Esc closes details and returns focus to the selected row.
                  </p>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.plainBtn}
                      data-testid="g10-detail-close"
                      onClick={closeDetail}
                    >
                      Close detail
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div
              className={styles.stateCard}
              data-testid="g10-state"
              data-state={dataState}
              role={dataState === 'denied' ? 'alert' : 'status'}
            >
              <h4 className={styles.answerTitle}>{copy.heading}</h4>
              <p className={styles.metaLine}>{copy.meta}</p>
              <p className={styles.bodyCopy}>{copy.body}</p>
              <p className={styles.note} data-testid="g10-state-source">
                {`Simulated example ${dataState} state · not a real device or permission result`}
              </p>
              {dataState === 'unavailable' ? (
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.plainBtn}
                    data-testid="g10-recheck"
                    disabled
                  >
                    Recheck camera
                  </button>
                  <p className={styles.note} data-testid="g10-recheck-reason">
                    {NO_PROBE_REASON}
                  </p>
                </div>
              ) : null}
              {dataState === 'denied' ? (
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    data-testid="g10-open-settings"
                    onClick={openSettings}
                  >
                    Open Settings
                  </button>
                  <p className={styles.note}>Opens Settings · no permission change.</p>
                </div>
              ) : null}
            </div>
          )}

          <p className={styles.defaultLine}>No frames, no inference, no stored photos.</p>
          <p className={styles.footerNote}>{copy.footer}</p>
        </section>
      </div>
    </div>
  );
}
