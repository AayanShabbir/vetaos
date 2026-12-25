import { useEffect, useRef } from 'react';
import { useStation } from '../useStation';
import styles from './Veta.module.css';
import { VetaPanel, type RenderVetaAvatar } from './VetaPanel';

/** Veta over the whole station area, for a /veta route. Do not mount the drawer beside it: one avatar at a time. */
export function VetaPage({ renderAvatar }: { renderAvatar?: RenderVetaAvatar }) {
  const { closeAthena, vetaScreen } = useStation();
  const inputRef = useRef<HTMLInputElement>(null);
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
            <span className={styles.pill}>{vetaScreen.label}</span>
          </>
        }
      />
    </section>
  );
}
