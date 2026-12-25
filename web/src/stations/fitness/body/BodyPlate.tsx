import { useId } from 'react';
import type { Day, Preview } from '../fit/fit';
import { restOf } from '../fit/facts';
import { REGION_NAMES, type RegionId } from '../fit/regions';
import type { Lens } from '../useFitness';
import { anchorOf, FIBRES, MUSCLES, OUTLINE, RAILS, SLICES, sideOf, type Side } from './plate';
import { useSize } from './useSize';
import styles from './Body.module.css';

const HALF = 18.6;
const TALL = 101;

export interface BodyPlateProps {
  day: Day;
  planned: Preview | null;
  selected: RegionId;
  lens: Lens;
  onSelect: (region: RegionId) => void;
}

/** 0 to 1: how much ink a region gets. Null when the value is not known. */
function inkOf(day: Day, region: RegionId, lens: Lens): number | null {
  const { recovery, strain } = day.regions[region];
  if (lens === 'strain') return strain;
  return recovery === null ? null : 1 - recovery;
}

/**
 * The muscles in a front and a back view, flat. It stands in the hero until the 3D hologram is part of
 * the app, and it needs no graphics context. The names beside it are the controls; this is the picture.
 */
export function BodyPlate({ day, planned, selected, lens, onSelect }: BodyPlateProps) {
  const id = useId();
  const [ref, { width, height }] = useSize<HTMLDivElement>({ width: 560, height: 560 });
  const scale = Math.max(1, Math.min((height - 24) / TALL, width / (HALF * 4 + 4)));
  const space = (width - HALF * 4 * scale) / 3;
  const top = (height - 24 - TALL * scale) / 2;
  const middle: Record<Side, number> = {
    front: space + HALF * scale,
    back: width - space - HALF * scale,
  };

  const lead = (region: RegionId) => {
    const side = sideOf(region);
    const rail = RAILS[side];
    const [x, y] = anchorOf(region);
    const to = { x: middle[side] + (side === 'front' ? -x : x) * scale, y: top + y * scale };
    const from = { x: side === 'front' ? 0 : width, y: ((rail.indexOf(region) + 0.5) / rail.length) * height };
    const way = side === 'front' ? 1 : -1;
    // Straight out of the name, then at 45 degrees where there is room for it.
    const bend = to.x - way * Math.min(Math.abs(to.y - from.y), Math.abs(to.x - from.x) - 8);
    return { d: `M${from.x} ${from.y}H${bend.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`, to };
  };

  const half = (side: Side, mirrored: boolean) => (
    <g transform={mirrored ? 'scale(-1 1)' : undefined}>
      <path className={styles.slices} d={SLICES[side]} />
      {MUSCLES[side].map(({ region, path, fibre }, index) => {
        const ink = inkOf(day, region, lens);
        const hit = (planned?.regions[region].added ?? 0) > 0;
        const rest = restOf(day.regions[region].recovery);
        return (
          <g
            key={index}
            className={styles.muscle}
            data-region={region}
            data-known={ink !== null}
            data-tired={(lens === 'recovery' && rest === 'tired') || undefined}
            data-hit={hit || undefined}
            data-on={region === selected || undefined}
            style={{ '--ink': `${Math.round(20 + (ink ?? 0) * 75)}%` } as React.CSSProperties}
            onClick={() => onSelect(region)}
          >
            <path className={styles.fill} d={path} />
            <path fill={`url(#${id}f${fibre})`} d={path} />
            {hit ? <path fill={`url(#${id}hit)`} d={path} /> : null}
          </g>
        );
      })}
    </g>
  );

  const view = (side: Side) => (
    <g transform={`translate(${middle[side].toFixed(1)} ${top.toFixed(1)}) scale(${scale.toFixed(3)})`}>
      <path className={styles.body} d={OUTLINE[side]} />
      {half(side, false)}
      {half(side, true)}
    </g>
  );

  const line = 4 / scale;
  const chosen = lead(selected);
  return (
    <div ref={ref} className={styles.plate} aria-hidden="true">
      <svg width={width} height={height}>
        <defs>
          {FIBRES.map((fibre) => (
            <pattern
              key={fibre}
              id={`${id}f${fibre}`}
              width={line}
              height={line}
              patternUnits="userSpaceOnUse"
              patternTransform={`rotate(${fibre})`}
            >
              <path className={styles.fibre} strokeWidth={1 / scale} d={`M0 ${line / 2}H${line}`} />
            </pattern>
          ))}
          <pattern
            id={`${id}hit`}
            width={6 / scale}
            height={6 / scale}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-45)"
          >
            <path className={styles.hatch} strokeWidth={2 / scale} d={`M0 ${3 / scale}H${6 / scale}`} />
          </pattern>
        </defs>
        {view('front')}
        {view('back')}
        {[...RAILS.front, ...RAILS.back].map((region) =>
          region === selected ? null : (
            <path
              key={region}
              className={styles.lead}
              data-tired={restOf(day.regions[region].recovery) === 'tired' || undefined}
              data-hit={(planned?.regions[region].added ?? 0) > 0 || undefined}
              d={lead(region).d}
            />
          ),
        )}
        <g className={styles.chosen}>
          <path d={chosen.d} />
          <circle cx={chosen.to.x} cy={chosen.to.y} r="3" />
        </g>
        <text x={middle.front} y={height - 4}>Front</text>
        <text x={middle.back} y={height - 4}>Back</text>
      </svg>
      <span className="sr-only">{REGION_NAMES[selected]}</span>
    </div>
  );
}
