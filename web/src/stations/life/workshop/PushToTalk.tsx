import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  DEFAULT_PTT_DENIED_REASON,
  DEFAULT_PTT_SETTINGS_PATH,
  DEFAULT_PTT_UNAVAILABLE_REASON,
  type PushToTalkProps,
} from './types';
import styles from './Workshop.module.css';

const INTERACTIVE_SELECTOR = 'button, a, input, textarea, select, [contenteditable="true"]';

export function PushToTalk({
  state = 'idle',
  draft = null,
  deniedReason = DEFAULT_PTT_DENIED_REASON,
  settingsPath = DEFAULT_PTT_SETTINGS_PATH,
  unavailableReason = DEFAULT_PTT_UNAVAILABLE_REASON,
  onHoldStart,
  onHoldEnd,
  onDraftDiscard,
  className,
}: PushToTalkProps) {
  const holdActiveRef = useRef(false);
  const unavailable = state === 'permission-denied' || state === 'device-unavailable';
  const holding = state === 'holding';

  useEffect(() => {
    if (unavailable) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      if (event.target instanceof HTMLElement && event.target.closest(INTERACTIVE_SELECTOR)) return;
      if (event.repeat || holding) return;
      event.preventDefault();
      holdActiveRef.current = true;
      onHoldStart?.();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      if (!holding && !holdActiveRef.current) return;
      holdActiveRef.current = false;
      onHoldEnd?.();
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-ptt-pad="true"]')) return;
      if (!holding && !holdActiveRef.current) return;
      holdActiveRef.current = false;
      onHoldEnd?.();
    };
    const onBlur = () => {
      if (!holding && !holdActiveRef.current) return;
      holdActiveRef.current = false;
      onHoldEnd?.();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('blur', onBlur);
    };
  }, [unavailable, holding, onHoldStart, onHoldEnd]);

  const startHold = () => {
    if (unavailable || holding) return;
    holdActiveRef.current = true;
    onHoldStart?.();
  };

  const endHold = () => {
    if (unavailable) return;
    holdActiveRef.current = false;
    onHoldEnd?.();
  };

  const onPadKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat && !holding) {
      holdActiveRef.current = true;
      onHoldStart?.();
    }
  };

  const onPadKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    onHoldEnd?.();
  };

  return (
    <section
      className={`${styles.ptt} ${className ?? ''}`}
      role="region"
      aria-label="Push-to-talk"
      data-testid="workshop-ptt"
      data-ptt-state={state}
    >
      <p className={styles.eyebrow}>Push-to-talk</p>

      {state === 'permission-denied' ? (
        <>
          <p className={styles.deniedReason} role="alert">
            {deniedReason}
          </p>
          <p className={styles.settingsPath} data-testid="ptt-settings-path">
            {settingsPath}
          </p>
        </>
      ) : null}

      {state === 'device-unavailable' ? (
        <p className={styles.unavailableReason} role="alert">
          {unavailableReason}
        </p>
      ) : null}

      {unavailable ? null : (
        <>
          {holding ? (
            <p className={styles.listening} role="status">
              Listening… release to stop.
            </p>
          ) : null}
          <button
            type="button"
            className={styles.pttPad}
            data-ptt-pad="true"
            aria-pressed={holding}
            aria-label={holding ? 'Release to stop' : 'Hold to talk'}
            onPointerDown={(event) => {
              event.preventDefault();
              try {
                event.currentTarget.setPointerCapture?.(event.pointerId);
              } catch {
                // Synthetic or inactive pointer cannot be captured; window release still ends the hold.
              }
              startHold();
            }}
            onPointerUp={endHold}
            onPointerCancel={endHold}
            onKeyDown={onPadKeyDown}
            onKeyUp={onPadKeyUp}
          >
            <span className={styles.pttPadLabel}>{holding ? 'Release to stop' : 'Hold to talk'}</span>
            <span className={styles.pttPadHint}>
              {holding ? 'Microphone open while held' : 'or hold Space'}
            </span>
          </button>
        </>
      )}

      {state === 'draft' && draft ? (
        <div className={styles.draft} data-testid="ptt-draft" role="group" aria-label="Push-to-talk draft">
          <p className={styles.draftTitle}>{`Draft · ${draft.durationLabel} · not sent`}</p>
          <p className={styles.draftNote}>Saved only as a draft. Nothing is uploaded or transcribed.</p>
          {draft.createdAtLabel ? (
            <p className={styles.draftMeta}>{`Written ${draft.createdAtLabel}`}</p>
          ) : null}
          <button
            type="button"
            className={styles.discardButton}
            onClick={() => onDraftDiscard?.(draft.id)}
          >
            Discard draft
          </button>
        </div>
      ) : null}
    </section>
  );
}
