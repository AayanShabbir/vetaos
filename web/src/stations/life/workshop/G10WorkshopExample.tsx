import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Meta, Row, StateChip } from '../../../components/kit/kit';
import {
  resolveStationReadState,
  type StationDataState,
  type StationReadState,
} from '../../../components/StationReadout';
import { StationContext } from '../../../shell/useStation';
import '../../../tokens/v4r4-dark.css';
import {
  Bay,
  BayState,
  Facts,
  OpenSettings,
  Recheck,
  RecordingLight,
  StopRow,
  Viewfinder,
} from './bay/Bay';
import { pressProps, useActions } from './bay/useActions';
import { G14ElectronicsBenchExample } from './G14ElectronicsBenchExample';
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
      'Permission was denied in this simulated example. No frame is shown.',
    placeholderNote: 'Not a photo · no replay after denial',
    heading: 'Denied · Permission denied',
    meta: 'Nothing stored · No replay',
    body: 'No saved frames are shown.',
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

const SAMPLE: Source = { state: 'sample', asOf: null };
const NO_CAMERA: Source = { state: 'unknown', asOf: null, reason: 'no camera is open in this view' };

export function G10WorkshopExample({ readState, onOpenLive, onClose }: G10WorkshopExampleProps) {
  const station = useContext(StationContext);
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const copy = dataState ? STATE_COPY[dataState] : LOCAL_COPY;
  const [selectedId, setSelectedId] = useState(EXAMPLE_FRAMES[0]!.id);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [selectionResolved, setSelectionResolved] = useState(resolved);
  // The row that gets the focus back when its details close.
  const [returnTo, setReturnTo] = useState<{ id: string } | null>(null);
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

  const actions = useMemo(() => {
    const openFrame: NamedAction = {
      name: 'workshop.openFrame',
      label: () => 'Show the details of a saved example frame',
      blocked: (id) =>
        dataState !== null
          ? 'No saved frame is shown in this state.'
          : EXAMPLE_FRAMES.some((frame) => frame.id === id)
            ? null
            : 'There is no such saved frame.',
      run: (id) => {
        setSelectedId(id);
        setInspectedId(id);
      },
    };
    const closeFrame: NamedAction = {
      name: 'workshop.closeFrame',
      label: () => 'Close the details of the saved frame',
      blocked: () => (inspectedId ? null : 'No details are open.'),
      run: () => {
        setInspectedId(null);
        setReturnTo({ id: selectedId });
      },
    };
    const cameraView: NamedAction = {
      name: 'workshop.cameraView',
      label: () => 'Show Camera Workshop. The camera stays off until you choose Go live',
      blocked: () => (onOpenLive ? null : 'Camera Workshop cannot be opened from here.'),
      run: () => onOpenLive?.(),
    };
    const openSettings: NamedAction = {
      name: 'workshop.openSettings',
      label: () => 'Open Settings. No permission changes',
      run: () => station?.selectStation('settings'),
    };
    const close: NamedAction = {
      name: 'workshop.close',
      label: () => 'Close Workshop',
      blocked: () => (onClose ? null : 'Workshop is not open over another screen.'),
      run: () => onClose?.(),
    };
    return { openFrame, closeFrame, cameraView, openSettings, close };
  }, [dataState, inspectedId, selectedId, station, onOpenLive, onClose]);
  useActions(useMemo(() => Object.values(actions), [actions]));

  useEffect(() => {
    if (returnTo) rowRefs.current[returnTo.id]?.focus();
  }, [returnTo]);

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

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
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

  const camera = (
    <Panel title="Camera" source={NO_CAMERA} className={styles.camera} headingLevel={3} data-testid="g10-camera">
      <Viewfinder
        testId="g10-placeholder"
        tag="Placeholder · camera work area"
        title={copy.placeholderTitle}
        copy={copy.placeholderCopy}
        note={copy.placeholderNote}
      />
      <StopRow prefix="g10" reason="No capture is active in this example view." reasonId="g10-stop-note" />
      <div data-testid="g10-privacy">
        <p>Privacy default</p>
        <p className={styles.strong}>Never auto-starts · Never shares remotely</p>
        <p>No frames, no inference, no stored photos.</p>
        <p>Token or retention changes need owner approval.</p>
      </div>
    </Panel>
  );

  return (
    <Bay
      title="Workshop"
      facts={[
        [
          'Life · Pinned project',
          dataState === 'denied'
            ? 'Route Life › Workshop · Source simulated example'
            : 'Route Life › Workshop · Source Example data',
        ],
        [
          <span key="provenance" data-testid="g10-provenance" role="status" aria-live="polite">
            {copy.provenance}
          </span>,
          'Design target, not implemented · Read-only',
        ],
      ]}
      light={<RecordingLight testId="g10-light" light={{ on: false, word: 'off · nothing records' }} />}
      tools={
        <>
          {onOpenLive ? (
            <Btn variant="chosen" action={actions.cameraView} data-testid="workshop-view-live">
              Camera Workshop
            </Btn>
          ) : null}
          {onClose ? <Btn action={actions.close}>Close Workshop</Btn> : null}
        </>
      }
      data-testid="g10-workshop"
    >
      <div className={styles.body}>
        {dataState === null ? (
          <G14ElectronicsBenchExample />
        ) : (
          <BayState
            state={dataState}
            title="Workshop"
            heading={copy.heading}
            source={SAMPLE}
            testId="g10-state"
            footer={copy.footer}
          >
            <p className={styles.strong}>{copy.meta}</p>
            <p>{copy.body}</p>
            <p data-testid="g10-state-source">
              {`Simulated example ${dataState} state · not a real device or permission result`}
            </p>
            {dataState === 'unavailable' ? (
              <Recheck label="Recheck camera" testId="g10-recheck" reason={NO_PROBE_REASON} />
            ) : null}
            {dataState === 'denied' ? (
              <OpenSettings action={actions.openSettings} testId="g10-open-settings" />
            ) : null}
          </BayState>
        )}

        <div className={styles.side}>
          {camera}
          {dataState === null ? (
            <Panel
              title="Build log · Example data"
              source={SAMPLE}
              className={styles.log}
              headingLevel={3}
              data-testid="g10-answer"
            >
              <div>
                <p className={styles.strong}>{copy.heading}</p>
                <p>{copy.meta}</p>
                <p>{copy.body}</p>
              </div>
              <ol className={styles.entries} aria-label="Saved frames - Example data">
                {EXAMPLE_FRAMES.map((frame, index) => {
                  const isSelected = frame.id === selectedId;
                  return (
                    <li key={frame.id} data-on={isSelected || undefined}>
                      <Row
                        ref={(element) => {
                          rowRefs.current[frame.id] = element;
                        }}
                        data-testid={`g10-row-${frame.id}`}
                        tabIndex={isSelected ? 0 : -1}
                        aria-current={isSelected ? 'true' : undefined}
                        selected={isSelected}
                        title="Saved frame"
                        trailing={`Answer · ${frame.timeLabel}`}
                        meta="Example data · Resting"
                        {...pressProps(actions.openFrame, frame.id)}
                        onKeyDown={(event) => handleRowKeyDown(event, index)}
                      />
                      {index === 0 ? (
                        <p className={styles.logLine}>
                          <StateChip>Bench test 14:02 · unverified</StateChip>
                        </p>
                      ) : null}
                      {inspected?.id === frame.id ? (
                        <div
                          className={styles.detail}
                          data-testid="g10-detail"
                          role="region"
                          aria-label="Saved frame detail"
                        >
                          <div className={styles.detailHead}>
                            <h4 className={styles.strong}>
                              {`Saved frame ${inspected.timeLabel} · Example data`}
                            </h4>
                            <Btn action={actions.closeFrame} data-testid="g10-detail-close">
                              Close detail
                            </Btn>
                          </div>
                          <Facts
                            rows={[
                              ['Saved frame', inspected.timeLabel],
                              ['State', 'Resting'],
                              ['Stored photos', 'None'],
                              ['Inference', 'Off'],
                              ['Remote share', 'Never'],
                              ['Content binding', `Frame beside Stop at ${inspected.timeLabel}`],
                            ]}
                          />
                          <Meta>
                            Selection kept. Esc closes details and returns focus to the selected row.
                          </Meta>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
              <Meta>{copy.footer}</Meta>
            </Panel>
          ) : null}
        </div>
      </div>
    </Bay>
  );
}
