import { useEffect } from 'react';
import {
  DEFAULT_DENIED_REASON,
  DEFAULT_SETTINGS_PATH,
  DEFAULT_UNAVAILABLE_REASON,
  type WorkshopCaptureProps,
} from './types';
import styles from './Workshop.module.css';

export function WorkshopCapture({
  state = 'off',
  savedFrame = null,
  frozenSeconds = 0,
  frameTimeLabel = '',
  deniedReason = DEFAULT_DENIED_REASON,
  settingsPath = DEFAULT_SETTINGS_PATH,
  unavailableReason = DEFAULT_UNAVAILABLE_REASON,
  videoRef,
  onGoLive,
  onStop,
  onEscape,
  className,
}: WorkshopCaptureProps) {
  const active = state === 'arming' || state === 'live' || state === 'frozen';
  const canGoLive = state === 'off' || state === 'released';
  const showNotes = state !== 'permission-denied' && state !== 'device-unavailable';

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      (onEscape ?? onStop)?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [active, onEscape, onStop]);

  return (
    <section
      className={`${styles.capture} ${className ?? ''}`}
      role="region"
      aria-label="Workshop camera"
      data-testid="workshop-capture"
      data-capture-state={state}
    >
      <div className={styles.bench} data-testid="workshop-bench">
        {state === 'live' ? (
          <video
            ref={videoRef}
            className={styles.video}
            muted
            playsInline
            aria-label="Live camera preview"
          />
        ) : state === 'frozen' ? (
          <div className={styles.frozenPlate} data-testid="workshop-frozen-frame" />
        ) : savedFrame ? (
          savedFrame.src ? (
            <img
              className={styles.savedImage}
              src={savedFrame.src}
              alt={savedFrame.alt ?? 'Last saved camera frame'}
            />
          ) : (
            <div className={styles.savedPlate} data-testid="workshop-saved-frame" />
          )
        ) : (
          <div className={styles.plate} data-testid="workshop-plate">
            No frame saved yet
          </div>
        )}
      </div>

      <div className={styles.statusRow}>
        {state === 'off' && savedFrame ? (
          <p className={styles.savedLabel} data-testid="workshop-saved-label">
            {`Saved frame · ${savedFrame.timeLabel}`}
          </p>
        ) : null}
        {state === 'arming' ? (
          <p className={styles.status} role="status">
            Arming camera…
          </p>
        ) : null}
        {state === 'live' ? (
          <p className={styles.status}>
            <span
              className={styles.liveIndicator}
              data-testid="workshop-live-indicator"
              data-state="live"
              role="img"
              aria-label="Live camera indicator"
            />
            <span>Live · capturing</span>
          </p>
        ) : null}
        {state === 'released' ? (
          <p className={styles.status} role="status">
            Camera off · device released
          </p>
        ) : null}
        {state === 'frozen' ? (
          <p className={styles.status} role="status">
            <span className={styles.frozenLabel}>{`Frozen · ${frozenSeconds}s`}</span>
            <span className={styles.frameTime}>{`Frame ${frameTimeLabel}`}</span>
          </p>
        ) : null}
        {state === 'permission-denied' ? (
          <p className={styles.deniedReason} role="alert">
            {deniedReason}
          </p>
        ) : null}
        {state === 'device-unavailable' ? (
          <p className={styles.unavailableReason} role="alert">
            {unavailableReason}
          </p>
        ) : null}
      </div>

      {state === 'permission-denied' ? (
        <p className={styles.settingsPath} data-testid="workshop-settings-path">
          {settingsPath}
        </p>
      ) : null}

      {state === 'frozen' ? (
        <p className={styles.suppressed}>Inference suppressed: frames are not arriving.</p>
      ) : null}

      {state === 'permission-denied' && savedFrame ? (
        <p className={styles.savedLabel} data-testid="workshop-saved-label">
          {`Saved frame · ${savedFrame.timeLabel}`}
        </p>
      ) : null}

      <div className={styles.actions}>
        {active ? (
          <button type="button" className={styles.stopButton} onClick={() => onStop?.()}>
            Stop
          </button>
        ) : null}
        {canGoLive ? (
          <button type="button" className={styles.goLiveButton} onClick={() => onGoLive?.()}>
            Go live
          </button>
        ) : null}
      </div>

      {showNotes ? (
        <>
          <p className={styles.note}>Nothing captures until you choose Go live.</p>
          <p className={styles.note}>Remote frame sharing is off and not offered.</p>
        </>
      ) : (
        <p className={styles.note}>Remote frame sharing is off and not offered.</p>
      )}
    </section>
  );
}
