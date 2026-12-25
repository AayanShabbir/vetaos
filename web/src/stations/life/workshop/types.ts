import type { ReactNode, Ref } from 'react';

/** Camera UI states. 'off' is the deny-by-default resting state; nothing auto-arms. */
export type WorkshopCaptureState =
  | 'off'
  | 'arming'
  | 'live'
  | 'released'
  | 'frozen'
  | 'permission-denied'
  | 'device-unavailable';

/** Push-to-talk UI states. 'draft' renders an inert P2 draft, never sent anywhere. */
export type PushToTalkState =
  | 'idle'
  | 'holding'
  | 'draft'
  | 'permission-denied'
  | 'device-unavailable';

export interface SavedFrame {
  /** Clock label such as "14:02". Rendered as `Saved frame · 14:02`. */
  timeLabel: string;
  /** Optional local image source for the dimmed saved frame. */
  src?: string;
  alt?: string;
}

export interface PushToTalkDraft {
  id: string;
  /** Duration label such as "00:04". */
  durationLabel: string;
  /** Optional clock label for when the draft was written. */
  createdAtLabel?: string;
}

export const DEFAULT_DENIED_REASON = 'Camera permission is denied, so the bench cannot start.';
export const DEFAULT_SETTINGS_PATH = 'System Settings › Privacy & Security › Camera';
export const DEFAULT_UNAVAILABLE_REASON = 'No camera is available. Connect a camera, then reopen Workshop.';
export const DEFAULT_PTT_DENIED_REASON = 'Microphone permission is denied, so push-to-talk cannot start.';
export const DEFAULT_PTT_SETTINGS_PATH = 'System Settings › Privacy & Security › Microphone';
export const DEFAULT_PTT_UNAVAILABLE_REASON =
  'No microphone is available. Connect a microphone, then reopen Workshop.';

export interface WorkshopCaptureProps {
  state?: WorkshopCaptureState;
  savedFrame?: SavedFrame | null;
  frozenSeconds?: number;
  frameTimeLabel?: string;
  deniedReason?: string;
  settingsPath?: string;
  unavailableReason?: string;
  videoRef?: Ref<HTMLVideoElement>;
  /** Explicit Go live gesture. Native layer arms camera and requests the stream. */
  onGoLive?: () => void;
  /** Stop, Escape, hide/minimize, visibility hidden, route leave, or close. Native layer stops tracks and releases. */
  onStop?: () => void;
  /** Escape while active. Defaults to onStop; native layer may also cancel a held microphone. */
  onEscape?: () => void;
  className?: string;
}

export interface PushToTalkProps {
  state?: PushToTalkState;
  draft?: PushToTalkDraft | null;
  deniedReason?: string;
  settingsPath?: string;
  unavailableReason?: string;
  /** Hold start. Native layer arms microphone and requests the audio stream. */
  onHoldStart?: () => void;
  /** Release/keyup. Native layer stops the track immediately, releases, then writes a P2 draft. */
  onHoldEnd?: () => void;
  onDraftDiscard?: (id: string) => void;
  className?: string;
}

export interface WorkshopProjectProps extends Omit<WorkshopCaptureProps, 'className' | 'state'> {
  captureState?: WorkshopCaptureState;
  pttState?: PushToTalkState;
  draft?: PushToTalkDraft | null;
  pttDeniedReason?: string;
  pttSettingsPath?: string;
  pttUnavailableReason?: string;
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
  onDraftDiscard?: (id: string) => void;
  onClose?: () => void;
  /** A button that leads back to the example view. The mount leaves it out while a device is open. */
  viewSwitch?: ReactNode;
}
