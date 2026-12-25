import { useEffect, useMemo, useState } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type PanelProps, type Source } from '../../../components/deck';
import { useNow } from '../../../components/deck/hooks';
import { Btn } from '../../../components/kit/kit';
import { Bay, Facts, RecordingLight, type RecordingLightState } from './bay/Bay';
import { useActions } from './bay/useActions';
import { WorkshopCapture } from './WorkshopCapture';
import { PushToTalk } from './PushToTalk';
import type { PushToTalkState, WorkshopCaptureState, WorkshopProjectProps } from './types';
import styles from './Workshop.module.css';

const CAMERA_WORD: Record<WorkshopCaptureState, string> = {
  off: 'off',
  arming: 'asked for, may be open',
  live: 'open',
  released: 'off, given back',
  frozen: 'open, frames stopped',
  'permission-denied': 'refused',
  'device-unavailable': 'not found',
};

const MICROPHONE_WORD: Record<PushToTalkState, string> = {
  idle: 'off',
  holding: 'open while held',
  draft: 'off, note kept as a draft',
  'permission-denied': 'refused',
  'device-unavailable': 'not found',
};

/** On from the moment a device may be open until it is given back. In doubt it is on. */
export function recordingLight(camera: WorkshopCaptureState, microphone: PushToTalkState): RecordingLightState {
  const open = [
    camera === 'live' || camera === 'frozen' ? 'camera' : camera === 'arming' ? 'camera opening' : null,
    microphone === 'holding' ? 'microphone' : null,
  ].filter(Boolean);
  if (open.length) return { on: true, word: `on · ${open.join(' and ')}` };
  return { on: false, word: 'off · nothing records' };
}

/**
 * Whether the preview is moving. An open camera is not yet a picture, and the panel must not say it is.
 * The video is found by its events inside the bay, so it does not matter how the caller holds its ref.
 * A video keeps its last picture, and says nothing of it, when its camera is pulled out: only the track tells.
 */
function usePicture(state: WorkshopCaptureState) {
  const [bay, setBay] = useState<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!bay || state !== 'live') return;
    const watched = new Set<MediaStreamTrack>();
    const trackEvents = ['ended', 'mute', 'unmute'] as const;
    const look = () => {
      const video = bay.querySelector('video');
      const stream = video?.srcObject;
      const tracks = stream && 'getVideoTracks' in stream ? stream.getVideoTracks() : null;
      for (const track of tracks ?? []) {
        if (watched.has(track)) continue;
        watched.add(track);
        for (const name of trackEvents) track.addEventListener?.(name, look);
      }
      const sending = tracks === null || tracks.some((track) => track.readyState === 'live' && !track.muted);
      setShown(video !== null && !video.paused && !video.ended && video.readyState >= 2 && sending);
    };
    // These events do not bubble, but they can be caught on the way down.
    const events = ['playing', 'pause', 'waiting', 'stalled', 'ended', 'emptied'] as const;
    for (const name of events) bay.addEventListener(name, look, true);
    look();
    return () => {
      for (const name of events) bay.removeEventListener(name, look, true);
      for (const track of watched) for (const name of trackEvents) track.removeEventListener?.(name, look);
      setShown(false);
    };
  }, [bay, state]);
  return [setBay, shown] as const;
}

function cameraSource(
  state: WorkshopCaptureState,
  picture: boolean,
  frozenSeconds: number | undefined,
  now: number,
): Source {
  if (state === 'live') {
    return picture
      ? { state: 'live', asOf: null, reason: 'the camera gives no time for its frames' }
      : { state: 'unknown', asOf: null, reason: 'the camera is open, but its picture is not moving' };
  }
  if (state === 'frozen') {
    // Nobody said for how long: that is an age not known, not an age of 0.
    const told = frozenSeconds !== undefined && Number.isFinite(frozenSeconds);
    return {
      state: 'stale',
      asOf: told ? new Date(now - frozenSeconds * 1000).toISOString() : null,
      reason: 'frames are not arriving',
    };
  }
  return { state: 'unknown', asOf: null, reason: 'no camera is open' };
}

/**
 * A panel whose source has an age that depends on the clock. Only the panel follows the clock: what is in it
 * is not rendered again each second.
 */
function ClockPanel({ read, ...rest }: Omit<PanelProps, 'source'> & { read: (now: number) => Source }) {
  return <Panel {...rest} source={read(useNow())} />;
}

/** What this window holds open is known at every moment, so its age is always now. */
const known = (now: number): Source => ({ state: 'live', asOf: new Date(now).toISOString() });

export function WorkshopProject({
  captureState = 'off',
  pttState = 'idle',
  savedFrame = null,
  frozenSeconds,
  frameTimeLabel = '',
  deniedReason,
  settingsPath,
  unavailableReason,
  pttDeniedReason,
  pttSettingsPath,
  pttUnavailableReason,
  draft = null,
  videoRef,
  onGoLive,
  onStop,
  onEscape,
  onHoldStart,
  onHoldEnd,
  onDraftDiscard,
  onClose,
  viewSwitch,
}: WorkshopProjectProps) {
  const [bayRef, picture] = usePicture(captureState);

  // Go live and Hold to talk are left out on purpose: only the owner's own hand opens a device.
  const close = useMemo<NamedAction>(
    () => ({
      name: 'workshop.close',
      label: () => 'Close Workshop. An open camera or microphone stops',
      blocked: () => (onClose ? null : 'Workshop is not open over another screen.'),
      run: () => onClose?.(),
    }),
    [onClose],
  );
  useActions(useMemo(() => [close], [close]));

  return (
    <Bay
      ref={bayRef}
      title="Workshop"
      facts={[
        ['Pinned project · Life', 'Route Life › Workshop › Camera Workshop'],
        ['Camera and microphone of this computer', 'They open only from Go live and Hold to talk'],
      ]}
      light={<RecordingLight testId="workshop-light" light={recordingLight(captureState, pttState)} />}
      tools={
        <>
          {viewSwitch}
          {onClose ? <Btn action={close}>Close Workshop</Btn> : null}
        </>
      }
      data-testid="workshop-project"
    >
      <div className={styles.project}>
        <ClockPanel
          hero
          title="Bench camera"
          read={(now) => cameraSource(captureState, picture, frozenSeconds, now)}
          className={styles.camera}
          headingLevel={3}
        >
          <WorkshopCapture
            state={captureState}
            savedFrame={savedFrame}
            frozenSeconds={frozenSeconds}
            frameTimeLabel={frameTimeLabel}
            deniedReason={deniedReason}
            settingsPath={settingsPath}
            unavailableReason={unavailableReason}
            videoRef={videoRef}
            onGoLive={onGoLive}
            onStop={onStop}
            onEscape={onEscape}
          />
        </ClockPanel>

        <div className={styles.side}>
          <ClockPanel
            title="Voice note"
            read={(now) =>
              pttState === 'holding' ? known(now) : { state: 'unknown', asOf: null, reason: 'no microphone is open' }
            }
            className={styles.voice}
            headingLevel={3}
          >
            <PushToTalk
              state={pttState}
              draft={draft}
              deniedReason={pttDeniedReason}
              settingsPath={pttSettingsPath}
              unavailableReason={pttUnavailableReason}
              onHoldStart={onHoldStart}
              onHoldEnd={onHoldEnd}
              onDraftDiscard={onDraftDiscard}
            />
          </ClockPanel>

          <ClockPanel
            title="What this window holds open"
            read={known}
            headingLevel={3}
          >
            <Facts
              rows={[
                ['Camera', CAMERA_WORD[captureState]],
                ['Microphone', MICROPHONE_WORD[pttState]],
                ['Frames sent away', 'never'],
                ['Stops on', 'Stop · Esc · close · hidden window'],
              ]}
            />
          </ClockPanel>
        </div>
      </div>
    </Bay>
  );
}
