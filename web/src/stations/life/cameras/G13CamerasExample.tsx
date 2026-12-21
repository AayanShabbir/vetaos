import {
  useContext,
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
import styles from './G13CamerasExample.module.css';

export interface G13CamerasExampleProps {
  /** Read state override for tests. Shipped view default shows the labelled static example. */
  readState?: StationReadState;
  onClose?: () => void;
}

interface ExampleCamera {
  id: string;
  name: string;
}

// Example fixtures only. No camera, grant, feed, timestamp or permission is a live claim.
const EXAMPLE_CAMERAS: readonly ExampleCamera[] = [
  { id: 'front-entry', name: 'Front entry' },
  { id: 'side-gate', name: 'Side gate' },
];

const NO_CAPTURE_REASON = 'Disabled · no capture exists in this build.';

interface StateCopy {
  heading: string;
  body: string;
  note: string;
}

const STATE_COPY: Record<StationDataState, StateCopy> = {
  empty: {
    heading: 'Empty · No feed or capture',
    body: 'No feed or capture exists for that source in this simulated example. No frame is shown.',
    note: 'Simulated example empty state · not a live camera or feed result',
  },
  unavailable: {
    heading: 'Unavailable · No capture source',
    body: 'No capture source is reachable in this build. No camera, grant or feed is shown.',
    note: 'Simulated example unavailable state · not a live camera or permission result',
  },
  denied: {
    heading: 'Denied · Example withheld',
    body: 'Example access denied · example fixtures are withheld. No substitute camera is opened. Nothing is cleared, cached or replayed.',
    note: 'Simulated example denied state · not a live camera or permission result',
  },
};

function nextIndexFor(key: string, index: number, length: number): number | null {
  if (key === 'ArrowDown') return Math.min(index + 1, length - 1);
  if (key === 'ArrowUp') return Math.max(index - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return null;
}

export function G13CamerasExample({ readState, onClose }: G13CamerasExampleProps) {
  const station = useContext(StationContext);
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const copy = dataState ? STATE_COPY[dataState] : null;
  const [selectedId, setSelectedId] = useState(EXAMPLE_CAMERAS[0]!.id);
  const [selectionResolved, setSelectionResolved] = useState(resolved);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Reset on read-state change so denial or unavailable keeps no selection or detail.
  if (selectionResolved !== resolved) {
    setSelectionResolved(resolved);
    setSelectedId(EXAMPLE_CAMERAS[0]!.id);
  }

  const selected =
    EXAMPLE_CAMERAS.find((camera) => camera.id === selectedId) ?? EXAMPLE_CAMERAS[0]!;

  const handleRowKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const nextIndex = nextIndexFor(event.key, index, EXAMPLE_CAMERAS.length);
    if (nextIndex !== null) {
      event.preventDefault();
      const next = EXAMPLE_CAMERAS[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const camera = EXAMPLE_CAMERAS[index];
      if (!camera) return;
      setSelectedId(camera.id);
    }
  };

  const openSettings = () => {
    station?.selectStation('settings');
  };

  return (
    <div className={styles.root} data-testid="g13-cameras" data-read-state={resolved}>
      <header className={styles.header}>
        <div className={styles.headingBlock}>
          <p className={styles.eyebrow}>Life · Pinned project</p>
          <h2 className={styles.title}>Cameras</h2>
          <p className={styles.metaLine}>One named camera, its grant and an honest placeholder.</p>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.chip} data-testid="g13-provenance">
            {dataState === null
              ? 'Example data · Not live / Not probed'
              : `Example data · Simulated ${dataState}`}
          </span>
          <span className={styles.chip}>Design target, not implemented</span>
          <span className={styles.chip}>Read-only</span>
          {onClose ? (
            <button type="button" className={styles.plainBtn} onClick={onClose}>
              Close Cameras
            </button>
          ) : null}
        </div>
      </header>

      <p className={styles.route}>
        {dataState === null
          ? 'Route Life › Cameras · Source Example data'
          : 'Route Life › Cameras · Source Simulated example'}
      </p>

      {dataState !== null && copy !== null ? (
        <div className={styles.stateWrap}>
          <div
            className={styles.stateCard}
            data-testid="g13-state"
            data-state={dataState}
            role={dataState === 'denied' ? 'alert' : 'status'}
          >
            <h3 className={styles.answerTitle}>{copy.heading}</h3>
            <p className={styles.bodyCopy}>{copy.body}</p>
            <p className={styles.note} data-testid="g13-state-source">
              {copy.note}
            </p>
            {dataState === 'denied' ? (
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  data-testid="g13-open-settings"
                  onClick={openSettings}
                >
                  Open Settings
                </button>
                <p className={styles.note}>Opens Settings · no permission change.</p>
              </div>
            ) : null}
            {dataState === 'unavailable' ? (
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.plainBtn}
                  data-testid="g13-recheck"
                  disabled
                  aria-describedby="g13-recheck-reason"
                >
                  Recheck camera
                </button>
                <p className={styles.note} id="g13-recheck-reason" data-testid="g13-recheck-reason">
                  Disabled · no camera probe exists in this build.
                </p>
              </div>
            ) : null}
          </div>
          <p className={styles.footerNote}>Design target, not implemented · Example data</p>
        </div>
      ) : (
        <div className={styles.body}>
          <section
            className={styles.panel}
            aria-label={`Camera · ${selected.name} · Example data`}
            data-testid="g13-camera"
          >
            <header className={styles.panelHead}>
              <h3 className={styles.panelTitle}>{`Camera · ${selected.name} · Example data`}</h3>
              <span className={styles.chip} data-testid="g13-state-word">
                <span aria-hidden="true">◇</span> Example state · Unverified
              </span>
            </header>

            <div className={styles.placeholder} data-testid="g13-placeholder">
              <span className={styles.placeholderTag}>Placeholder · camera work area</span>
              <p className={styles.placeholderTitle}>No feed or capture for that source</p>
              <p className={styles.placeholderCopy}>
                Placeholder frame. No camera image is captured or shown here.
              </p>
              <p className={styles.placeholderNote}>Not a photo · no capture is stored or shown</p>
            </div>

            <div className={styles.stopRow} data-testid="g13-stop-row">
              <button
                type="button"
                className={styles.stopBtn}
                data-testid="g13-stop"
                disabled
                aria-describedby="g13-stop-reason"
              >
                <span aria-hidden="true">■</span> Stop
              </button>
              <div className={styles.indicatorBlock} data-testid="g13-indicator">
                <span className={styles.chip}>
                  <span className={styles.dot} aria-hidden="true" /> Indicator off
                </span>
                <p className={styles.caption}>
                  Indicator lamp beside Stop. On only while capturing.
                </p>
                <p className={styles.caption} id="g13-stop-reason" data-testid="g13-stop-reason">
                  {NO_CAPTURE_REASON}
                </p>
              </div>
            </div>

            <div className={styles.sectionBlock} data-testid="g13-grant">
              <p className={styles.eyebrow}>Grant · Example data</p>
              <p className={styles.answerTitle}>No grant exists · Example data</p>
              <p className={styles.bodyCopy}>
                Example fixture only. No grant exists and no permission is requested in this build.
              </p>
              <dl className={styles.kv}>
                <div>
                  <dt>Camera</dt>
                  <dd>Front entry · Example data</dd>
                </div>
                <div>
                  <dt>Purpose</dt>
                  <dd>Example · Check the front door after a delivery alert</dd>
                </div>
                <div>
                  <dt>Window</dt>
                  <dd>Example · 13:00–15:00 today</dd>
                </div>
              </dl>
            </div>

            <div className={styles.sectionBlock} data-testid="g13-context">
              <p className={styles.eyebrow}>Context · Example data</p>
              <p className={styles.note}>
                Example context only. Camera inventory, live probe, timestamp origin and freshness
                cutoff are UNKNOWN in this build.
              </p>
            </div>

            <div className={styles.sectionBlock} data-testid="g13-facts">
              <p className={styles.eyebrow}>Camera state · Example data</p>
              <dl className={styles.kv}>
                <div>
                  <dt>State</dt>
                  <dd>Unverified · Example data</dd>
                </div>
                <div>
                  <dt>Freshness cutoff</dt>
                  <dd>UNKNOWN</dd>
                </div>
                <div>
                  <dt>Stored frames</dt>
                  <dd>None</dd>
                </div>
                <div>
                  <dt>Substitute camera</dt>
                  <dd>Never</dd>
                </div>
              </dl>
            </div>

            <div className={styles.sectionBlock}>
              <p className={styles.eyebrow}>Cameras · Example data</p>
              <ul className={styles.rows} aria-label="Cameras - Example data">
                {EXAMPLE_CAMERAS.map((camera, index) => {
                  const isSelected = camera.id === selected.id;
                  return (
                    <li key={camera.id}>
                      <button
                        type="button"
                        ref={(element) => {
                          rowRefs.current[camera.id] = element;
                        }}
                        className={`${styles.rowBtn} ${isSelected ? styles.rowBtnSelected : ''}`}
                        data-testid={`g13-row-${camera.id}`}
                        tabIndex={isSelected ? 0 : -1}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => setSelectedId(camera.id)}
                        onKeyDown={(event) => handleRowKeyDown(event, index)}
                      >
                        <span className={styles.rowTitle}>{camera.name}</span>
                        <span className={styles.rowMain}>Example data · Read-only</span>
                        <span className={styles.rowMeta}>Not opened · Example data</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className={styles.note} data-testid="g13-selected">
                {`Selected camera · ${selected.name} · Example data`}
              </p>
            </div>

            <p className={styles.footerNote}>Design target, not implemented · Example data</p>
          </section>
        </div>
      )}
    </div>
  );
}
