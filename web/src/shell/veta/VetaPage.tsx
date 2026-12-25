import { useEffect, useRef } from 'react';
import { useStation } from '../useStation';
import { useCameraBelow } from './cameraBelow';
import styles from './Veta.module.css';
import { VetaPanel, type RenderVetaAvatar } from './VetaPanel';

/** Veta over the whole station area, for the /veta route. Do not mount the drawer beside it: one avatar at a time. */
export function VetaPage({ renderAvatar }: { renderAvatar?: RenderVetaAvatar }) {
  const { closeAthena, hasScreen, vetaScreen } = useStation();
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraOn = useCameraBelow();
  // The page takes the drawer's place, also when the drawer was open on the way here.
  useEffect(() => closeAthena(), [closeAthena]);

  return (
    <section id="veta-page" className={styles.page} data-hud="on" aria-label="Veta">
      <VetaPanel
        size="page"
        inputRef={inputRef}
        renderAvatar={renderAvatar}
        header={
          <>
            <h1 className={styles.title}>Veta</h1>
            {hasScreen ? (
              <span className={styles.pill} data-testid="veta-from">
                from {vetaScreen.label}
              </span>
            ) : null}
            {/* The live region is always there; one that appears together with its text is often not read out. */}
            <span role="status">
              {cameraOn ? (
                <span className={styles.cameraOn} data-testid="veta-camera-below">
                  ● Camera on in {vetaScreen.label}. Esc goes back to it.
                </span>
              ) : null}
            </span>
          </>
        }
      />
    </section>
  );
}
