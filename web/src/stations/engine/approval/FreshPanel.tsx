import { Panel, type PanelProps } from '../../../components/deck';
import { useNow } from '../../../components/deck/hooks';
import { FRESH_MS } from '../github/freshness';

/**
 * A panel whose LIVE wears off. A read that nobody repeats stays in memory for hours, so past
 * `maxAgeMs` it says STALE with its age. Only this frame follows the clock, not what stands in it.
 */
export function FreshPanel({
  source,
  maxAgeMs = FRESH_MS,
  children,
  ...rest
}: PanelProps & {
  /** How long a read counts as live. GitHub's limit when it is not given. */
  maxAgeMs?: number;
}) {
  const now = useNow();
  const old = source.state === 'live' && source.asOf !== null && now - Date.parse(source.asOf) > maxAgeMs;
  return (
    <Panel {...rest} source={old ? { ...source, state: 'stale' } : source}>
      {children}
    </Panel>
  );
}
