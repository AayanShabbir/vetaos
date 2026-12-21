import { WorkshopCapture } from './WorkshopCapture';
import { PushToTalk } from './PushToTalk';
import type { WorkshopProjectProps } from './types';
import styles from './Workshop.module.css';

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
}: WorkshopProjectProps) {
  return (
    <section className={styles.project} data-testid="workshop-project" aria-label="Workshop project">
      <header className={styles.projectHeader}>
        <div>
          <p className={styles.eyebrow}>Pinned project · Life</p>
          <h2 className={styles.title}>Workshop</h2>
        </div>
        {onClose ? (
          <button type="button" className={styles.closeButton} onClick={onClose}>
            Close Workshop
          </button>
        ) : null}
      </header>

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
    </section>
  );
}
