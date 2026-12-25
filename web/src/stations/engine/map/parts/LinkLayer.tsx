import { useState } from 'react';
import { scaleFor, type Rect, type Spot, type Tag } from '../forceLayout';
import { bandOf, widthOf, type HandOver, type TopoLink } from '../topologyModel';
import { PLACES, type Place } from '../mapModel';
import { named } from './named';
import styles from '../EngineMapView.module.css';

/** True when something that was up went down while it was on screen. It is what makes a link glitch. */
export function useBroke(down: boolean): boolean {
  const [wasUp, setWasUp] = useState(!down);
  if (!down && !wasUp) setWasUp(true);
  return down && wasUp;
}

/** A slow reply travels slowly: 1.2 s across a link at 0 ms, 6 s at 300 ms and up. */
const travel = (delay: number | null) => `${(1.2 + (Math.min(delay ?? 0, 300) / 300) * 4.8).toFixed(2)}s`;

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
  const moving = lit && link.calls > 0;
  return (
    <g
      className={styles.wire}
      data-wire={link.id}
      data-band={bandOf(link)}
      data-lit={lit || undefined}
      data-picked={picked || undefined}
      data-broke={broke || undefined}
    >
      {link.calls > 0 ? <path className={styles.cable} d={d} strokeWidth={widthOf(link.calls, scale)} /> : null}
      <path className={styles.core} d={d} />
      {moving ? <path className={styles.flow} d={d} style={{ animationDuration: travel(link.delay) }} /> : null}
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
  tags,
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
  tags: readonly Tag[];
  lit: ReadonlySet<string>;
  pickedLink: string | null;
  pickedPlace: Place | null;
}) {
  const bands = new Map(links.map((link) => [link.id, bandOf(link)]));
  return (
    <svg className={styles.wires} width={width} height={height} aria-hidden="true">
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
          <g key={hand.id} data-link={`${hand.from}-${hand.to}`}>
            <path className={styles.handTrack} d={d} />
            <path className={styles.handFlow} d={d} />
          </g>
        );
      })}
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
