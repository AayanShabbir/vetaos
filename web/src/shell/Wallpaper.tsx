import { useStation } from './useStation';
import styles from './Wallpaper.module.css';

export function Wallpaper() {
  const { activeDomain } = useStation();
  const space = activeDomain === 'engine' ? 'engine' : activeDomain === 'life' ? 'life' : 'apple';

  return (
    <>
      <div
        id="sky-backdrop"
        className={styles.skyBackdrop}
        data-space={space}
        aria-hidden="true"
      />
      <div
        className={`v4-ambient-field ${styles.ambientField}`}
        data-space={space}
        aria-hidden="true"
      >
        <svg
          className={`v4-optical-rings ${styles.opticalRings}`}
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
        >
          <circle className={`v4-optical-ring ${styles.opticalRing}`} cx="720" cy="450" r="280" />
          <circle
            className={`v4-optical-ring ${styles.opticalRingInner}`}
            cx="720"
            cy="450"
            r="440"
          />
          <circle className={`v4-optical-ring ${styles.opticalRing}`} cx="720" cy="450" r="610" />
        </svg>
      </div>
    </>
  );
}
