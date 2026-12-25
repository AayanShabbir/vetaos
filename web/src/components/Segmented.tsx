import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import chamferStyles from './chamfer.module.css';
import styles from './Segmented.module.css';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  testId?: string;
  disabled?: boolean;
  /** Optional extra data-* attributes on the option button. */
  attrs?: Record<`data-${string}`, string>;
  /** Optional node rendered instead of the plain label text. */
  content?: ReactNode;
}

export interface SegmentedProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  variant?: 'pill' | 'inset' | 'hud';
  roleMode?: 'tablist' | 'radiogroup';
  loading?: boolean;
  emptyText?: string;
  error?: string;
  testId?: string;
  className?: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  variant = 'pill',
  roleMode = 'tablist',
  loading = false,
  emptyText = 'No options.',
  error,
  testId,
  className,
}: SegmentedProps<T>) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  if (loading) {
    return (
      <div className={styles.skeletonWrap} aria-busy="true" data-testid={testId}>
        <span className={chamferStyles.skeleton} style={{ width: '180px', height: '32px' }} />
      </div>
    );
  }

  if (error) {
    return (
      <p className={chamferStyles.errorNote} role="alert" data-testid={testId}>
        {error}
      </p>
    );
  }

  if (options.length === 0) {
    return (
      <p className={chamferStyles.emptyNote} data-testid={testId}>
        {emptyText}
      </p>
    );
  }

  const enabledIndices = options
    .map((o, i) => (o.disabled ? -1 : i))
    .filter((i) => i >= 0);

  const focusEnabledAt = (targetIdx: number) => {
    const opt = options[targetIdx];
    if (opt && !opt.disabled) {
      onChange(opt.value);
      btnRefs.current[targetIdx]?.focus();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (enabledIndices.length === 0) return;
    const pos = enabledIndices.indexOf(idx);

    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextPos = pos === -1 ? 0 : (pos + 1) % enabledIndices.length;
      const targetIdx = enabledIndices[nextPos];
      if (targetIdx !== undefined) focusEnabledAt(targetIdx);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevPos =
        pos === -1
          ? enabledIndices.length - 1
          : (pos - 1 + enabledIndices.length) % enabledIndices.length;
      const targetIdx = enabledIndices[prevPos];
      if (targetIdx !== undefined) focusEnabledAt(targetIdx);
    } else if (e.key === 'Home') {
      e.preventDefault();
      const targetIdx = enabledIndices[0];
      if (targetIdx !== undefined) focusEnabledAt(targetIdx);
    } else if (e.key === 'End') {
      e.preventDefault();
      const targetIdx = enabledIndices[enabledIndices.length - 1];
      if (targetIdx !== undefined) focusEnabledAt(targetIdx);
    }
  };

  const count = options.length;

  return (
    <div
      className={[styles.root, styles[variant], className].filter(Boolean).join(' ')}
      role={roleMode}
      aria-label={ariaLabel}
      data-testid={testId}
    >
      <span
        className={styles.indicator}
        aria-hidden="true"
        style={{
          width: `${100 / count}%`,
          transform: `translateX(${selectedIndex * 100}%)`,
        }}
      />
      {options.map((opt, idx) => {
        const isSelected = opt.value === value;
        const roleProps =
          roleMode === 'tablist'
            ? { role: 'tab' as const, 'aria-selected': isSelected }
            : { role: 'radio' as const, 'aria-checked': isSelected };
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            disabled={opt.disabled}
            tabIndex={isSelected ? 0 : -1}
            className={[styles.option, isSelected ? styles.active : ''].filter(Boolean).join(' ')}
            data-testid={opt.testId}
            {...opt.attrs}
            onClick={() => {
              if (!opt.disabled) onChange(opt.value);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            {...roleProps}
          >
            {opt.content ?? opt.label}
          </button>
        );
      })}
    </div>
  );
}
