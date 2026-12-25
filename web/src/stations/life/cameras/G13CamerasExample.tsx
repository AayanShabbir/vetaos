import { useContext, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Ladder, Panel, Waterfall, type Source } from '../../../components/deck';
import { Btn, Meta, StateChip } from '../../../components/kit/kit';
import {
  resolveStationReadState,
  type StationDataState,
  type StationReadState,
} from '../../../components/StationReadout';
import { StationContext } from '../../../shell/useStation';
import { useWide } from '../../engine/shared/useWide';
import {
  Bay,
  BayState,
  Facts,
  OpenSettings,
  Recheck,
  RecordingLight,
  StopRow,
  Viewfinder,
} from '../workshop/bay/Bay';
import { useActions } from '../workshop/bay/useActions';
import { ContactSheet } from './ContactSheet';
import { FRAMES, FROM, highest, LANES, STEP, TO, type SampleFrame } from './samples';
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

const SAMPLE: Source = { state: 'sample', asOf: null };
const NO_CAPTURE: Source = {
  state: 'unknown',
  asOf: null,
  reason: 'nothing captures in this build',
};
const NOT_READ: Source = {
  state: 'unknown',
  asOf: null,
  reason: 'no camera is asked for its state in this build',
};

/** The frame a camera opens on: the one with the most movement. */
const OPENING = Object.fromEntries(
  Object.entries(FRAMES).map(([id, frames]) => [
    id,
    frames.reduce((best, frame) =>
      (frame.top?.value ?? -1) > (best.top?.value ?? -1) ? frame : best,
    ).id,
  ]),
);

const FIRST = EXAMPLE_CAMERAS[0]!;

/** For each zone of a camera: the chosen half hour, and the highest of the day under it. */
function zoneRows(id: string, frame: SampleFrame) {
  return LANES[id]!.map((lane, index) => ({
    id: lane.id,
    label: lane.label,
    value: frame.zones?.[index]?.value ?? null,
    pair: highest(lane.readings),
  }));
}

function frameText(name: string, frame: SampleFrame): string {
  if (!frame.zones) return `${name} · ${frame.time} · no reading`;
  return `${name} · ${frame.time} · ${frame.zones.map((zone) => `${zone.label} ${zone.value}`).join(' · ')}`;
}

export function G13CamerasExample({ readState, onClose }: G13CamerasExampleProps) {
  const station = useContext(StationContext);
  const wide = useWide();
  const resolved = resolveStationReadState(readState, 'local');
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const [selectedId, setSelectedId] = useState(FIRST.id);
  const [frameIds, setFrameIds] = useState(OPENING);
  const [selectionResolved, setSelectionResolved] = useState(resolved);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Reset on read-state change so denial or unavailable keeps no selection or detail.
  if (selectionResolved !== resolved) {
    setSelectionResolved(resolved);
    setSelectedId(FIRST.id);
    setFrameIds(OPENING);
  }

  const selected = EXAMPLE_CAMERAS.find((camera) => camera.id === selectedId) ?? FIRST;
  const frameId = frameIds[selected.id]!;
  const slot = FRAMES[selected.id]!.findIndex((item) => item.id === frameId);
  const frame = FRAMES[selected.id]![slot]!;

  const actions = useMemo(() => {
    const notShown = dataState === null ? null : 'No example camera is shown in this state.';
    const nameOf = (id: string) => EXAMPLE_CAMERAS.find((camera) => camera.id === id)?.name;
    const choose: NamedAction = {
      name: 'cameras.choose',
      label: (id) => `Choose ${nameOf(id) ?? 'a camera'}. It opens no camera`,
      blocked: (id) => notShown ?? (nameOf(id) ? null : 'Say which camera: front-entry or side-gate.'),
      run: setSelectedId,
    };
    const showFrame: NamedAction = {
      name: 'cameras.showFrame',
      label: () => 'Read the example movement of one half hour',
      blocked: (id) => {
        const known = FRAMES[id.split(':')[0]!]?.some((item) => item.id === id);
        return notShown ?? (known ? null : 'There is no such frame.');
      },
      run: (id) => {
        const camera = id.split(':')[0]!;
        setSelectedId(camera);
        setFrameIds((old) => ({ ...old, [camera]: id }));
      },
    };
    const openSettings: NamedAction = {
      name: 'cameras.openSettings',
      label: () => 'Open Settings. No permission changes',
      run: () => station?.selectStation('settings'),
    };
    const close: NamedAction = {
      name: 'cameras.close',
      label: () => 'Close Cameras',
      blocked: () => (onClose ? null : 'Cameras is not open over another screen.'),
      run: () => onClose?.(),
    };
    return { choose, showFrame, openSettings, close };
  }, [dataState, station, onClose]);
  useActions(useMemo(() => Object.values(actions), [actions]));

  const handleRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const camera = EXAMPLE_CAMERAS[index]!;
    const nextIndex = nextIndexFor(event.key, index, EXAMPLE_CAMERAS.length);
    if (nextIndex !== null) {
      event.preventDefault();
      const next = EXAMPLE_CAMERAS[nextIndex]!;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const frames = FRAMES[camera.id]!;
      const to = frames.findIndex((item) => item.id === frameIds[camera.id]) + (event.key === 'ArrowLeft' ? -1 : 1);
      const next = frames[Math.min(frames.length - 1, Math.max(0, to))]!;
      setFrameIds((old) => ({ ...old, [camera.id]: next.id }));
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelectedId(camera.id);
    }
  };

  const light = <RecordingLight testId="g13-light" light={{ on: false, word: 'off · nothing records' }} />;
  const close = onClose ? <Btn action={actions.close}>Close Cameras</Btn> : null;
  const provenance = (
    <span data-testid="g13-provenance">
      {dataState === null
        ? 'Example data · Not live / Not probed'
        : `Example data · Simulated ${dataState}`}
    </span>
  );
  const facts = [
    [
      'Life · Pinned project',
      dataState === null
        ? 'Route Life › Cameras · Source Example data'
        : 'Route Life › Cameras · Source Simulated example',
    ],
    [provenance, 'Design target, not implemented · Read-only'],
  ] as const;

  if (dataState !== null) {
    const copy = STATE_COPY[dataState];
    return (
      <Bay title="Cameras" facts={facts} light={light} tools={close} data-testid="g13-cameras" data-read-state={resolved}>
        <BayState
          state={dataState}
          title="Cameras"
          heading={copy.heading}
          source={{ state: 'sample', asOf: null }}
          testId="g13-state"
          footer="Design target, not implemented · Example data"
        >
          <p>{copy.body}</p>
          <p data-testid="g13-state-source">{copy.note}</p>
          {dataState === 'denied' ? (
            <OpenSettings action={actions.openSettings} testId="g13-open-settings" />
          ) : null}
          {dataState === 'unavailable' ? (
            <Recheck
              label="Recheck camera"
              testId="g13-recheck"
              reason="Disabled · no camera probe exists in this build."
            />
          ) : null}
        </BayState>
      </Bay>
    );
  }

  return (
    <Bay title="Cameras" facts={facts} light={light} tools={close} data-testid="g13-cameras" data-read-state={resolved}>
      <div className={styles.body}>
        <Panel
          hero
          title="Contact sheet · movement by half hour"
          source={SAMPLE}
          className={styles.wall}
          headingLevel={3}
          data-testid="g13-wall"
        >
          <ul className={styles.sheets} aria-label="Cameras - Example data">
            {EXAMPLE_CAMERAS.map((camera, index) => (
              <ContactSheet
                key={camera.id}
                ref={(element) => {
                  rowRefs.current[camera.id] = element;
                }}
                id={camera.id}
                name={camera.name}
                frames={FRAMES[camera.id]!}
                selected={camera.id === selected.id}
                slot={slot}
                pick={actions.choose}
                pickFrame={actions.showFrame}
                onKeyDown={(event) => handleRowKeyDown(event, index)}
              />
            ))}
          </ul>
          <div className={styles.readout}>
            <span data-testid="g13-frame" role="status">
              {frameText(selected.name, frame)}
            </span>
            <Meta>Drawn, not photos · ↑↓ camera · ←→ frame</Meta>
          </div>
        </Panel>

        <Panel title="Movement by zone · 24 h" source={SAMPLE} className={styles.motion} headingLevel={3} data-testid="g13-motion">
          <div className={styles.falls}>
            {EXAMPLE_CAMERAS.map((camera) => (
              <Waterfall
                key={camera.id}
                label={camera.name}
                lanes={LANES[camera.id]!}
                from={FROM}
                to={TO}
                step={STEP}
                laneHeight={wide ? 24 : 16}
                max={100}
                timeZone="UTC"
              />
            ))}
          </div>
        </Panel>

        <div className={styles.side}>
          <Panel
            title={`Camera · ${selected.name} · Example data`}
            source={NO_CAPTURE}
            className={styles.camera}
            headingLevel={3}
            data-testid="g13-camera"
          >
            <Viewfinder
              testId="g13-placeholder"
              tag="Placeholder · camera work area"
              title="No feed or capture for that source"
              copy="Placeholder frame. No camera image is captured or shown here."
              note="Not a photo · no capture is stored or shown"
            />
            <StopRow
              prefix="g13"
              reason={NO_CAPTURE_REASON}
              reasonId="g13-stop-reason"
              reasonTestId="g13-stop-reason"
            />
            <div className={styles.chosen}>
              <span data-testid="g13-selected">{`Selected camera · ${selected.name} · Example data`}</span>
              <StateChip data-testid="g13-state-word">Example state · Unverified</StateChip>
            </div>
          </Panel>

          {wide ? (
            <Panel title="Movement by zone, both cameras" source={SAMPLE} headingLevel={3}>
              {EXAMPLE_CAMERAS.map((camera) => {
                const at = FRAMES[camera.id]!.find((item) => item.id === frameIds[camera.id])!;
                return (
                  <Ladder
                    key={camera.id}
                    label={`${camera.name} · ${at.time}`}
                    rows={zoneRows(camera.id, at)}
                    names={['this half hour', 'highest of the day']}
                    max={100}
                  />
                );
              })}
            </Panel>
          ) : null}

          <Panel title="Grant · Example data" source={SAMPLE} headingLevel={3} data-testid="g13-grant">
            <div>
              <p className={styles.strong}>No grant exists · Example data</p>
              <p>Example fixture only. No grant exists and no permission is requested in this build.</p>
            </div>
            <Facts
              rows={[
                ['Camera', 'Front entry · Example data'],
                ['Purpose', 'Example · Check the front door after a delivery alert'],
                ['Window', 'Example · 13:00–15:00 today'],
              ]}
            />
          </Panel>

          <Panel title="Camera state · Example data" source={NOT_READ} headingLevel={3} data-testid="g13-facts">
            <Facts
              rows={[
                ['State', 'Unverified · Example data'],
                ['Freshness cutoff', 'UNKNOWN'],
                ['Stored frames', 'None'],
                ['Substitute camera', 'Never'],
              ]}
            />
            <Meta>
              <span data-testid="g13-context">
                Example context only. Camera inventory, live probe, timestamp origin and freshness cutoff
                are UNKNOWN in this build.
              </span>
            </Meta>
          </Panel>
        </div>
      </div>
    </Bay>
  );
}
