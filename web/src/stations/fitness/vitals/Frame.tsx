import type { ReactNode } from 'react';
import { Panel, type PanelProps } from '../../../components/deck';
import type { Source } from './contract';
import styles from './Vitals.module.css';

/** One bay: the deck's panel, with a short fact in its top line. `missing` says why there is nothing to read here. */
export function Frame({
  source,
  missing,
  meta,
  ...rest
}: Omit<PanelProps, 'source' | 'actions'> & { source: Source; missing?: string | null; meta?: ReactNode }) {
  return (
    <Panel
      {...rest}
      // Two bays can have one title, so the longer name is the one that is read out.
      aria-labelledby={rest['aria-label'] ? undefined : rest['aria-labelledby']}
      // The heading above the bays already gives the reason of the file as a whole.
      source={missing ? { state: 'unknown', asOf: null, reason: missing } : { state: source.state, asOf: source.asOf }}
      actions={meta ? <span className={styles.meta}>{meta}</span> : null}
    />
  );
}
