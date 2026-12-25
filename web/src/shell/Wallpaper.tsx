import { useStation } from './useStation';
import styles from './Wallpaper.module.css';

/** The plain window ground behind every station. No picture, sky or scene is loaded for it. */
export function Wallpaper() {
  const { activeDomain } = useStation();
  const space = activeDomain === 'engine' ? 'engine' : activeDomain === 'life' ? 'life' : 'apple';

  return <div id="sky-backdrop" className={styles.skyBackdrop} data-space={space} aria-hidden="true" />;
}
