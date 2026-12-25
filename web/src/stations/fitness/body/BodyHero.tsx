import { useCallback, useEffect, useRef } from 'react';
import { BodyHologram } from '../../../body';
import type { BodyState } from '../../../body/bodyTypes';
import { useOnlyStage } from '../../../components/stage/useOnlyStage';
import { useMotionLevel } from '../../../motion';
import type { RegionId } from '../fit/regions';
import { LEVEL, REACH, type Side } from './rails';
import styles from './BodyHero.module.css';

/** From the middle of a name in the rail to the height of its region on the standing body. */
function Leaders({ side, rail, chosen }: { side: Side; rail: readonly RegionId[]; chosen: RegionId }) {
  const x = (part: number) => (side === 'front' ? part : 100 - part);
  return (
    <svg className={styles.leaders} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {rail.map((id, index) => (
        <path
          key={id}
          data-on={id === chosen || undefined}
          d={`M${x(0)} ${((index + 0.5) / rail.length) * 100}H${x(20)}L${x(80)} ${onStage(id)}H${x(100)}`}
        />
      ))}
    </svg>
  );
}

/** The figure stands from 4.6% to 90.6% of the stage's height, whatever the size. */
const onStage = (id: RegionId) => 4.6 + LEVEL[id] * 0.86;

/**
 * The body hologram between two rails of names. Life and Fitness both use it, so both show one body with one set of
 * numbers. The rails name every muscle, so the hologram's own table and heading are not shown a second time.
 */
export function BodyHero({
  state,
  rails,
  chosen,
  onChoose,
}: {
  state: BodyState;
  rails: Record<Side, readonly RegionId[]>;
  chosen: RegionId;
  onChoose: (id: RegionId) => void;
}) {
  const place = useRef<HTMLDivElement>(null);
  const shown = useRef<RegionId | null>(chosen);
  const on = useOnlyStage(place);
  const reduced = useMotionLevel() !== 'full';

  // The hologram keeps its own choice. A choice made beside it is passed on by its own row.
  const pass = useCallback((id: RegionId) => {
    if (shown.current !== id) place.current?.querySelector<HTMLElement>(`tr[data-region="${id}"]`)?.click();
  }, []);
  useEffect(() => pass(chosen), [chosen, on, pass]);

  const onSelect = (id: RegionId | null) => {
    shown.current = id;
    if (id) onChoose(id);
    // One muscle is always chosen on these screens.
    else queueMicrotask(() => pass(chosen));
  };

  return (
    <div className={styles.hero}>
      <Leaders side="front" rail={rails.front} chosen={chosen} />
      <div ref={place} className={styles.stage}>
        {on ? <BodyHologram state={state} reduced={reduced} initial={chosen} onSelect={onSelect} /> : null}
        <span
          className={styles.aim}
          data-side={rails.front.includes(chosen) ? 'front' : 'back'}
          style={{ top: `${onStage(chosen)}%`, width: `calc(50% - ${REACH[chosen]}cqh)` }}
          aria-hidden="true"
        />
      </div>
      <Leaders side="back" rail={rails.back} chosen={chosen} />
    </div>
  );
}
