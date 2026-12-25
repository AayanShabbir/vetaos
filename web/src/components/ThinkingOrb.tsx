import { STATE_MARK } from './HarnessSprite';
import styles from './ThinkingOrb.module.css';

export interface ThinkingOrbProps {
  state: 'idle' | 'thinking' | 'alert';
  size?: 24 | 40;
  ariaLabel?: string;
  decorative?: boolean;
  className?: string;
  testId?: string;
}

const STATE_CLASS = {
  idle: '',
  thinking: styles.isThinking,
  alert: styles.isAlert,
} as const;

// The same shapes as the harness marks: running, idle, needs you.
const MARK = {
  idle: STATE_MARK.idle,
  thinking: STATE_MARK.working,
  alert: STATE_MARK.attention,
} as const;

export function ThinkingOrb({
  state,
  size = 40,
  ariaLabel,
  decorative = false,
  className,
  testId,
}: ThinkingOrbProps) {
  return (
    <span
      className={[styles.orb, size === 24 ? styles.sm : '', STATE_CLASS[state], className ?? '']
        .filter(Boolean)
        .join(' ')}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : ariaLabel ?? state}
      aria-hidden={decorative || undefined}
      data-testid={testId}
    >
      <svg className={styles.mark} viewBox="0 0 16 16" width={16} height={16} aria-hidden="true">
        <path d={MARK[state]} />
      </svg>
    </span>
  );
}
