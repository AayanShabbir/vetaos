import { MODULES, RING_GAP, TICK_DEG, type ModuleId } from './model';
import styles from './VetaMark.module.css';

const at = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(8 + Math.cos(a) * r).toFixed(2)} ${(8 - Math.sin(a) * r).toFixed(2)}`;
};
const ARC = 6.9;
// The break is drawn wider than on the big ring, so that it is still a break at 16 px.
const RING = `M${at(RING_GAP[0] - 4, ARC)}A${ARC} ${ARC} 0 1 1 ${at(RING_GAP[1] + 6, ARC)}`;

export interface VetaMarkProps {
  size?: number;
  /** Modules whose tick is lit. */
  modules?: readonly ModuleId[];
  /** Give a title when the mark stands alone; next to the word "Veta" it stays silent. */
  title?: string;
}

/** Veta's sign: the open ring with its seven ticks. Drawn for 16 px, takes the text colour. */
export function VetaMark({ size = 16, modules = [], title }: VetaMarkProps) {
  return (
    <svg
      className={styles.mark}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path className={styles.ring} d={RING} />
      {MODULES.map(({ id }, i) => (
        <path
          key={id}
          className={styles.tick}
          data-lit={modules.includes(id) || undefined}
          d={`M${at(TICK_DEG[i]!, 3.4)}L${at(TICK_DEG[i]!, 5.4)}`}
        />
      ))}
    </svg>
  );
}
