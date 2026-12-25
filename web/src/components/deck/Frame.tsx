import { use, type ComponentProps, type ReactNode } from 'react';
import { Meta, StateChip } from '../kit/kit';
import { PanelTitle } from './title';
import type { Signal } from './types';
import styles from './Frame.module.css';

/** The shared body of every part: a name line, the graphic, and a version in words for a screen reader. */
export function Frame({
  label,
  value,
  signal,
  text,
  children,
  className,
  ...rest
}: Omit<ComponentProps<'figure'>, 'value'> & {
  label: string;
  value?: ReactNode;
  signal?: Signal;
  /** The table or sentence that says what the graphic shows. */
  text?: ReactNode;
}) {
  const named = use(PanelTitle) !== label;
  return (
    <figure
      aria-label={label}
      {...rest}
      className={[styles.frame, className].filter(Boolean).join(' ')}
    >
      {named || signal || value !== undefined ? (
        <figcaption className={styles.head}>
          {named ? <Meta className={styles.label}>{label}</Meta> : null}
          {signal ? <Verdict signal={signal} /> : null}
          {value === undefined ? null : <span className={styles.value}>{value}</span>}
        </figcaption>
      ) : null}
      {children}
      {text ? <div className={`sr-only ${styles.text}`}>{text}</div> : null}
    </figure>
  );
}

/** The kit's StateChip. It has no tone for running, so that one takes the white-hot ink here. */
export function Verdict({ signal }: { signal: Signal }) {
  const { tone, word } = signal;
  if (tone !== 'run') return <StateChip tone={tone}>{word}</StateChip>;
  return (
    <span className={styles.run}>
      <StateChip tone="ok">{word}</StateChip>
    </span>
  );
}
