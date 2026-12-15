import { useEffect, useRef } from 'react';
import type { SolarFocusProjection } from './solar/solarScene';
import { useStation } from './useStation';
import styles from './SolarStage.module.css';

/**
 * Life's only way to School: a native button over the live projection of the real Mars body.
 * Mount it only while the overview is the active, rendered backdrop. Position is written straight to the DOM
 * each frame (no React state), and the button is hidden while there is no live, in-frustum projection.
 */
export function MarsTarget({ projectMars }: { projectMars: () => SolarFocusProjection | null }) {
  const { selectStation } = useStation();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const button = buttonRef.current;
      const mars = projectMars();
      if (button) {
        if (mars) {
          const size = Math.max(44, mars.diameter);
          button.style.width = `${size}px`;
          button.style.height = `${size}px`;
          button.style.transform = `translate(${mars.centreX - size / 2}px, ${mars.centreY - size / 2}px)`;
        }
        button.hidden = !mars;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [projectMars]);

  return (
    <button
      ref={buttonRef}
      id="life-mars-target"
      type="button"
      className={styles.marsTarget}
      aria-label="Mars: Open School"
      hidden
      onClick={() => {
        const mars = projectMars();
        if (!mars) {
          if (buttonRef.current) buttonRef.current.hidden = true;
          return;
        }
        selectStation('school');
      }}
    >
      <span className={styles.marsCue} aria-hidden="true">
        Mars · School
      </span>
    </button>
  );
}
