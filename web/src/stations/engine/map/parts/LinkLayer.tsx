import { useState } from 'react';
import { entryOf, scaleFor, type Rect, type Spot, type Tag } from '../forceLayout';
import { bandOf, widthOf, type HandOver, type TopoLink } from '../topologyModel';
import { PLACES, type Place } from '../mapModel';
import { named } from './named';
import styles from '../EngineMapView.module.css';

/** True when something that was up went down while it was on screen. It is what makes a link glitch. */
export function useBroke(down: boolean, up = !down): boolean {
  const [wasUp, setWasUp] = useState(up);
  if (up && !wasUp) setWasUp(true);
  return down && wasUp;
}

/** An arrow with its point at 0 0, always wider than its own line. */
export function arrowPath(calls: number, scale: number): string {
  const half = Math.round(widthOf(calls, scale) / 2 + 3);
  return `M0 0L${-half * 2} ${half}V${-half}Z`;
}

function Arrow({ from, to, calls, scale }: { from: Spot; to: Spot; calls: number; scale: number }) {
  const tip = entryOf(from, to, 3);
  if (!tip) return null;
  const { x, y, angle } = tip;
  return (
    <path
      className={styles.arrow}
      d={arrowPath(calls, scale)}
      transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)})`}
    />
  );
}

function LinkLine({
  link,
  from,
  to,
  scale,
  lit,
  picked,
}: {
  link: TopoLink;
  from: Spot;
  to: Spot;
  scale: number;
  lit: boolean;
  picked: boolean;
}) {
  const broke = useBroke(link.down !== null);
  const d = `M${from.x} ${from.y}L${to.x} ${to.y}`;
  const calls = link.calls ?? 0;
  return (
    <g
      className={styles.wire}
      data-wire={link.id}
      data-band={bandOf(link)}
      data-lit={lit || undefined}
      data-picked={picked || undefined}
      data-broke={broke || undefined}
    >
      {calls ? <path className={styles.cable} d={d} strokeWidth={widthOf(calls, scale)} /> : null}
      <path className={styles.core} d={d} />
      <Arrow from={from} to={to} calls={calls} scale={scale} />
      <path className={styles.hit} d={d} {...named('map.pickLink', link.id)} />
    </g>
  );
}

export function LinkLayer({
  width,
  height,
  places,
  spots,
  links,
  hands,
  lit,
  pickedLink,
  pickedPlace,
}: {
  width: number;
  height: number;
  places: Record<Place, Rect>;
  spots: ReadonlyMap<string, Spot>;
  links: readonly TopoLink[];
  hands: readonly HandOver[];
  lit: ReadonlySet<string>;
  pickedLink: string | null;
  pickedPlace: Place | null;
}) {
  return (
    <svg className={styles.wires} data-focus={lit.size > 0 || undefined} width={width} height={height} aria-hidden="true">
      {PLACES.map((place) => {
        const { x, y, w, h } = places[place];
        return (
          <rect
            key={place}
            className={styles.ground}
            data-picked={pickedPlace === place || undefined}
            x={x + 0.5}
            y={y + 0.5}
            width={Math.max(0, w - 1)}
            height={Math.max(0, h - 1)}
          />
        );
      })}
      {links.map((link) => {
        const from = spots.get(link.from);
        const to = spots.get(link.to);
        if (!from || !to) return null;
        return (
          <LinkLine
            key={link.id}
            link={link}
            from={from}
            to={to}
            scale={scaleFor(width)}
            lit={lit.has(link.id)}
            picked={pickedLink === link.id}
          />
        );
      })}
      {hands.map((hand) => {
        const from = spots.get(hand.fromAgent);
        const to = spots.get(hand.toAgent);
        if (!from || !to) return null;
        const d = `M${from.x} ${from.y}L${to.x} ${to.y}`;
        return (
          <g key={hand.id} className={styles.hand} data-link={`${hand.from}-${hand.to}`}>
            <path className={styles.handTrack} d={d} />
            <Arrow from={from} to={to} calls={0} scale={scaleFor(width)} />
          </g>
        );
      })}
    </svg>
  );
}

/** The words on the links. They lie over the moving marks, so a number is always whole. */
export function TagLayer({ width, height, links, tags }: { width: number; height: number; links: readonly TopoLink[]; tags: readonly Tag[] }) {
  const bands = new Map(links.map((link) => [link.id, bandOf(link)]));
  return (
    <svg className={`${styles.wires} ${styles.tags}`} width={width} height={height} aria-hidden="true">
      {tags.map((tag) => (
        <g key={tag.id} className={styles.tag} data-band={bands.get(tag.id)}>
          <rect x={tag.x} y={tag.y} width={tag.w} height={tag.h} />
          <text x={tag.x + 4} y={tag.y + 12}>
            {tag.text}
          </text>
        </g>
      ))}
    </svg>
  );
}
