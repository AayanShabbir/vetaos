import type { ReactNode } from 'react';
import { Panel, type PanelProps } from '../../../components/deck';
import { useNow } from '../../../components/deck/hooks';

/** GitHub is read when the screen opens, when the window comes to the front, and on demand. */
const FRESH_MS = 5 * 60_000;

/**
 * A panel whose LIVE wears off. A read that nobody repeats stays in memory for hours, so past
 * `FRESH_MS` it says STALE with its age. Only this frame follows the clock, not what stands in it.
 */
export function FreshPanel({
  source,
  whenOld,
  children,
  ...rest
}: PanelProps & {
  /** The way to a new read. Shown once the old one has worn off. */
  whenOld?: ReactNode;
}) {
  const now = useNow();
  const old = source.state === 'live' && source.asOf !== null && now - Date.parse(source.asOf) > FRESH_MS;
  return (
    <Panel {...rest} source={old ? { ...source, state: 'stale' } : source}>
      {old || source.state === 'stale' ? whenOld : null}
      {children}
    </Panel>
  );
}
