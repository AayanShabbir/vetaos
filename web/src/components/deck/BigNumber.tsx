import { Meta } from '../kit/kit';
import { isKnown, say, whole, type Format } from './format';
import { Frame } from './Frame';
import { Tick } from './Tick';
import type { Reading, Signal } from './types';
import styles from './BigNumber.module.css';

export interface Change {
  /** Difference with the earlier value. Null when there is nothing to compare with. */
  by: Reading;
  /** Over what time, for example "since yesterday". */
  over: string;
}

export function changeText(change: Change, unit = '', format: Format = whole): string {
  if (!isKnown(change.by)) return `change not known ${change.over}`;
  if (change.by === 0) return `no change ${change.over}`;
  return `${change.by > 0 ? '▲' : '▼'} ${say(Math.abs(change.by), unit, format)} ${change.over}`;
}

/** The one number a panel is about, with what it changed. */
export function BigNumber({
  label,
  value,
  unit,
  format = whole,
  change,
  signal,
}: {
  label: string;
  value: Reading;
  unit?: string;
  format?: Format;
  change?: Change;
  signal?: Signal;
}) {
  return (
    <Frame label={label} signal={signal}>
      <span className={styles.number} data-known={isKnown(value)}>
        <Tick value={value} unit={unit} format={format} />
      </span>
      {change ? <Meta>{changeText(change, unit, format)}</Meta> : null}
    </Frame>
  );
}
