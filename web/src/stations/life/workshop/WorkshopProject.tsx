import { useEffect, useMemo, useState, type Ref } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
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
  arming: 'asked for, not open yet',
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
    camera === 'live' || camera === 'frozen' ? 'camera' : null,
    microphone === 'holding' ? 'microphone' : null,
  ].filter(Boolean);
  if (open.length) return { on: true, word: `on · ${open.join(' and ')}` };
  return { on: false, word: camera === 'arming' ? 'off · camera asked for' : 'off · nothing records' };
}

/** Whether the preview is moving. An open camera is not yet a picture, and the panel must not say it is. */
function usePicture(video: Ref<HTMLVideoElement> | undefined, state: WorkshopCaptureState): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const element = state === 'live' && video && typeof video === 'object' ? video.current : null;
    if (!element) return;
    const look = () => setShown(!element.paused && element.readyState >= 2);
    const events = ['playing', 'pause', 'emptied'] as const;
    for (const name of events) element.addEventListener(name, look);
    return () => {
      for (const name of events) element.removeEventListener(name, look);
      setShown(false);
    };
  }, [video, state]);
  return shown;
}

function cameraSource(state: WorkshopCaptureState, picture: boolean): Source {
  if (state === 'live') {
    return picture
      ? { state: 'live', asOf: null, reason: 'the camera gives no time for its frames' }
      : { state: 'unknown', asOf: null, reason: 'the camera is open, but its picture is not moving' };
  }
  if (state === 'frozen') return { state: 'stale', asOf: null, reason: 'frames are not arriving' };
  return { state: 'unknown', asOf: null, reason: 'no camera is open' };
}

export function WorkshopProject({
  captureState = 'off',
  pttState = 'idle',
  savedFrame = null,
  frozenSeconds = 0,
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
  const picture = usePicture(videoRef, captureState);
  // What this window holds open is known at every moment, so its age is always now.
  const now = useNow();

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
        <Panel
          hero
          title="Bench camera"
          source={cameraSource(captureState, picture)}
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
        </Panel>

        <div className={styles.side}>
          <Panel
            title="Voice note"
            source={
              pttState === 'holding'
                ? { state: 'live', asOf: new Date(now).toISOString() }
                : { state: 'unknown', asOf: null, reason: 'no microphone is open' }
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
          </Panel>

          <Panel
            title="What this window holds open"
            source={{ state: 'live', asOf: new Date(now).toISOString() }}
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
          </Panel>
        </div>
      </div>
    </Bay>
  );
}
