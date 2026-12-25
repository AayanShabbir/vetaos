import { useId, type ComponentProps, type ReactNode } from 'react';
import { Meta } from '../kit/kit';
import { PanelTitle } from './title';
import { Truth } from './Truth';
import type { Source } from './types';
import styles from './Panel.module.css';

export interface PanelProps extends Omit<ComponentProps<'section'>, 'title'> {
  title: string;
  source: Source;
  /** The one hero of the screen. Only a hero has glow, bloom and scanlines. */
  hero?: boolean;
  /** Veta points at this panel. */
  pointed?: boolean;
  /** Set it when the screen moves focus here without the keyboard. Keyboard focus shows by itself. */
  focused?: boolean;
  actions?: ReactNode;
  headingLevel?: 2 | 3 | 4;
}

/** A frame with its title and its truth set into the top line. */
export function Panel({
  title,
  source,
  hero,
  pointed,
  focused,
  actions,
  headingLevel = 2,
  children,
  className,
  ...rest
}: PanelProps) {
  const id = useId();
  const Heading = `h${headingLevel}` as const;
  const reason = source.reason ?? (source.state === 'unknown' ? 'reason not given' : null);
  return (
    <section
      aria-labelledby={id}
      {...rest}
      className={[styles.panel, className].filter(Boolean).join(' ')}
      data-hero={hero || undefined}
      data-pointed={pointed || undefined}
      data-focused={focused || undefined}
      data-state={source.state}
    >
      <header className={styles.top}>
        <Heading id={id} className={styles.title} title={title}>
          {title}
        </Heading>
        <span className={styles.rule} />
        {actions}
        <Truth source={source} />
      </header>
      <div className={styles.body}>
        {reason ? <Meta className={styles.reason}>{reason}</Meta> : null}
        <PanelTitle value={title}>{children}</PanelTitle>
      </div>
      {pointed ? <span className={styles.pointer}>◂ Veta points here</span> : null}
      <span className={styles.brackets} aria-hidden="true" data-part="brackets" />
    </section>
  );
}
