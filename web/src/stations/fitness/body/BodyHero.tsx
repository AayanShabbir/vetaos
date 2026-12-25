import { useRef } from 'react';
import { BodyHologram } from '../../../body';
import type { BodyState } from '../../../body/bodyTypes';
import { useOnlyStage } from '../../../components/stage/useOnlyStage';
import { useMotionLevel } from '../../../motion';
import type { RegionId } from '../fit/regions';
import { LEVEL, type Side } from './rails';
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
  const on = useOnlyStage(place);
  const reduced = useMotionLevel() !== 'full';

  return (
    <div className={styles.hero}>
      <Leaders side="front" rail={rails.front} chosen={chosen} />
      <div ref={place} className={styles.stage}>
        {on ? (
          <BodyHologram compact state={state} reduced={reduced} chosen={chosen} onSelect={(id) => id && onChoose(id)} />
        ) : null}
      </div>
      <Leaders side="back" rail={rails.back} chosen={chosen} />
    </div>
  );
}
