import { useSyncExternalStore, type CSSProperties } from 'react';
import type { Spot } from '../forceLayout';
import type { HandOver, TopoLink } from '../topologyModel';
import styles from '../EngineMapView.module.css';

/** The space between two marks on one line. */
const APART = 128;
const HAND_SECONDS = 4;

/** A slow reply travels slowly: from one mark to the next in 1.2 s at 0 ms, and in 6 s at 300 ms and up. */
const paceOf = (delay: number | null) => 1.2 + (Math.min(delay ?? 0, 300) / 300) * 4.8;

function watchHidden(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** True while the tab cannot be seen. */
const useHidden = () => useSyncExternalStore(watchHidden, () => document.hidden);

function Marks({ from, to, seconds, hand }: { from: Spot; to: Spot; seconds: number; hand?: boolean }) {
  const count = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / APART));
  const turn = `rotate(${Math.atan2(to.y - from.y, to.x - from.x).toFixed(3)}rad)`;
  return Array.from({ length: count }, (_, index) => (
    <span
      key={index}
      data-hand={hand}
      style={
        {
          '--from': `translate(${from.x}px, ${from.y}px) ${turn}`,
          '--to': `translate(${to.x}px, ${to.y}px) ${turn}`,
          animationDuration: `${(seconds * count).toFixed(2)}s`,
          animationDelay: `${(-seconds * index).toFixed(2)}s`,
        } as CSSProperties
      }
    />
  ));
}

/**
 * What moves on the lines: calls on the links of the picked thing, and work one agent waits for. Only
 * `transform` changes, so the compositor moves the marks and nothing is laid out or painted again.
 */
export function FlowLayer({
  links,
  hands,
  spots,
  lit,
}: {
  links: readonly TopoLink[];
  hands: readonly HandOver[];
  spots: ReadonlyMap<string, Spot>;
  lit: ReadonlySet<string>;
}) {
  const hidden = useHidden();
  return (
    <div className={styles.flows} data-flows data-hidden={hidden || undefined} aria-hidden="true">
      {links.map((link) => {
        const from = spots.get(link.from);
        const to = spots.get(link.to);
        if (!from || !to || !link.calls || !lit.has(link.id)) return null;
        return <Marks key={link.id} from={from} to={to} seconds={paceOf(link.delay)} />;
      })}
      {hands.map((hand) => {
        const from = spots.get(hand.fromAgent);
        const to = spots.get(hand.toAgent);
        return from && to ? <Marks key={hand.id} from={from} to={to} seconds={HAND_SECONDS} hand /> : null;
      })}
    </div>
  );
}
