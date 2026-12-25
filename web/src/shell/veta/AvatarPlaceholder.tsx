import styles from './Veta.module.css';

/** Holds the avatar's place: Veta's own mark, still, in the colour of a line. */
export function AvatarPlaceholder() {
  return (
    <svg className={styles.placeholder} viewBox="0 0 24 24" data-testid="veta-avatar-placeholder" aria-hidden="true">
      <path d="M10 4 12 9l5 2-5 2-2 5-2-5-5-2 5-2zM18 15l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" />
    </svg>
  );
}
