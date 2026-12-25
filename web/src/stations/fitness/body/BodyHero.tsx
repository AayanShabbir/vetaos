import { useRef } from 'react';
import { BodyHologram } from '../../../body';
import type { BodyState } from '../../../body/bodyTypes';
import { useOnlyStage } from '../../../components/stage/useOnlyStage';
import { useMotionLevel } from '../../../motion';
import type { RegionId } from '../fit/regions';
import styles from './BodyHero.module.css';

/**
 * The body hologram between two rails of names. Life and Fitness both use it, so both show one body with one set of
 * numbers. The rails name every muscle, so the hologram's own table and heading are not shown a second time.
 */
export function BodyHero({
  state,
  chosen,
  onChoose,
}: {
  state: BodyState;
  chosen: RegionId;
  onChoose: (id: RegionId) => void;
}) {
  const place = useRef<HTMLDivElement>(null);
  const on = useOnlyStage(place);
  const reduced = useMotionLevel() !== 'full';

  return (
    <div className={styles.hero}>
      <div ref={place} className={styles.stage}>
        {on ? (
          <BodyHologram compact state={state} reduced={reduced} chosen={chosen} onSelect={(id) => id && onChoose(id)} />
        ) : null}
      </div>
    </div>
  );
}
