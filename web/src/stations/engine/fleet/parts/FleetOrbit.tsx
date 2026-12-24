import { type JSX, type KeyboardEvent } from 'react';
import { hueProps } from '../../../../components/kit/kit';
import styles from './FleetOrbit.module.css';

export interface OrbitHarness {
  id: string;
  name: string;
  machine: 'Mac' | 'Rig' | 'Cloud';
  signedIn: boolean;
  share: number | null;
  state: string;
}

const WIDTH = 1200;
const HEIGHT = 280;
const HUB_Y = 130;
const ORBIT_X = 150;
const ORBIT_Y = 84;
const RING_R = 22;
const RING_C = 2 * Math.PI * RING_R;
const DOT_R = 14;

const MACHINES: ReadonlyArray<{ name: OrbitHarness['machine']; x: number }> = [
  { name: 'Mac', x: 200 },
  { name: 'Rig', x: 600 },
  { name: 'Cloud', x: 1000 },
];

/** Share is a 0..1 fraction of the harness limit. */
function percentOf(share: number | null): number | null {
  if (share === null) return null;
  return Math.round(Math.max(0, Math.min(1, share)) * 100);
}

export function FleetOrbit({
  harnesses,
  selectedId,
  onSelect,
}: {
  harnesses: OrbitHarness[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}): JSX.Element {
  const press = (id: string) => (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect(id);
  };

  return (
    <svg className={styles.orbit} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="Fleet orbit">
      {MACHINES.map((machine) => {
        const orbit = harnesses.filter((h) => h.machine === machine.name);
        return (
          <g key={machine.name} className={styles.machine}>
            <circle className={styles.hub} cx={machine.x} cy={HUB_Y} r={34} />
            <circle className={styles.hubInner} cx={machine.x} cy={HUB_Y} r={26} />
            <text className={styles.hubLabel} x={machine.x} y={HUB_Y + 5} textAnchor="middle">
              {machine.name}
            </text>
            {orbit.map((h, i) => {
              // Pairs sit side by side, more sit on the diagonals, so no label crosses a hub.
              const angle = (i / orbit.length) * Math.PI * 2 + (orbit.length === 2 ? Math.PI : Math.PI / 4);
              const x = machine.x + Math.cos(angle) * ORBIT_X;
              const y = HUB_Y + Math.sin(angle) * ORBIT_Y;
              const selected = h.id === selectedId;
              const percent = percentOf(h.share);
              const hue = hueProps(h.id);
              const classes = [styles.node, hue.className, selected && styles.selected, !h.signedIn && styles.signedOut]
                .filter(Boolean)
                .join(' ');
              return (
                <g
                  key={h.id}
                  {...hue}
                  className={classes}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  aria-label={`${h.name}, ${machine.name}, ${percent === null ? 'usage unknown' : `${percent}% of limit`}, ${h.state}`}
                  onClick={() => onSelect(h.id)}
                  onKeyDown={press(h.id)}
                >
                  <line className={styles.tether} x1={machine.x} y1={HUB_Y} x2={x} y2={y} />
                  <circle className={styles.track} cx={x} cy={y} r={RING_R} />
                  {percent === null ? null : (
                    <circle
                      className={styles.fill}
                      cx={x}
                      cy={y}
                      r={RING_R}
                      strokeDasharray={`${(percent / 100) * RING_C} ${RING_C}`}
                      transform={`rotate(-90 ${x} ${y})`}
                    />
                  )}
                  <circle className={styles.dot} cx={x} cy={y} r={DOT_R} />
                  <text className={styles.name} x={x} y={y + 42} textAnchor="middle">
                    {h.name}
                  </text>
                  <text className={styles.percent} x={x} y={y + 60} textAnchor="middle">
                    {percent === null ? '—' : `${percent}%`}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
