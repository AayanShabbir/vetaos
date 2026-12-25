import { useLayoutEffect, useRef } from 'react';
import { Btn } from '../components/kit/kit';
import { useStation } from './useStation';
import { VetaPanel, type RenderVetaAvatar } from './veta/VetaPanel';
import vetaStyles from './veta/Veta.module.css';
import styles from './AthenaDrawer.module.css';

/** The control that opened the drawer, or the Veta button when that control is gone. */
function returnTarget(opener: Element | null): HTMLElement | null {
  const usable =
    opener instanceof HTMLElement &&
    opener !== document.body &&
    opener.isConnected &&
    !opener.closest('[hidden], dialog:not([open])');
  return usable ? opener : document.getElementById('btn-veta-ai-toggle');
}

export function AthenaDrawer({ renderAvatar }: { renderAvatar?: RenderVetaAvatar } = {}) {
  const { activeDomain, athenaOpen, closeAthena, vetaScreen } = useStation();
  const drawerRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (!athenaOpen) return;
    const drawer = drawerRef.current;
    const opener = document.activeElement;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      // The page stays usable beside the drawer: a focus that already moved there is left alone.
      const now = document.activeElement;
      if (now === document.body || drawer?.contains(now)) returnTarget(opener)?.focus({ preventScroll: true });
    };
  }, [athenaOpen]);

  return (
    <>
      <aside
        ref={drawerRef}
        id="veta-ai-drawer"
        className={`veta-ai-drawer g-drawer g-window ${athenaOpen ? 'is-open' : ''} ${styles.vetaAiDrawer}`}
        role="dialog"
        aria-label="Veta"
        data-shell-chrome=""
        data-hud="on"
        data-space={activeDomain === 'engine' ? 'engine' : 'apple'}
        data-open={String(athenaOpen)}
        aria-hidden={!athenaOpen}
        hidden={!athenaOpen}
      >
        <VetaPanel
          size="dock"
          active={athenaOpen}
          renderAvatar={renderAvatar}
          inputRef={inputRef}
          header={
            <>
              <h2 className={`panel-title ${vetaStyles.title}`}>Veta</h2>
              <span id="veta-ai-context-pill" className={`veta-ai-context-pill ${vetaStyles.pill}`}>
                {vetaScreen.label}
              </span>
              <Btn
                id="veta-ai-close-btn"
                className={styles.vetaAiCloseBtn}
                data-ai-close="1"
                data-testid="athena-close"
                aria-label="Close Veta"
                onClick={closeAthena}
              >
                Close
              </Btn>
            </>
          }
        />
      </aside>

      <div
        id="veta-ai-popup"
        className={`veta-ai-action-popup ${styles.vetaAiPopup}`}
        role="status"
        aria-live="polite"
        data-visible="false"
        hidden
      >
        <span className="v4-badge is-blue">AI Action</span>
        <span id="veta-ai-popup-summary" className="veta-ai-popup-summary" />
        <div className="veta-ai-popup-actions">
          <button id="veta-ai-undo-btn" className="obs-btn obs-btn-pill is-primary" type="button">
            Undo
          </button>
          <button
            id="veta-ai-popup-dismiss"
            className="obs-btn obs-btn-pill obs-btn-ghost"
            type="button"
            aria-label="Dismiss action notification"
          >
            ×
          </button>
        </div>
      </div>
    </>
  );
}
