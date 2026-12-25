import { useWidth } from '../../../../components/deck/hooks';
import { clockText, type SinceBin } from '../overviewRuns';
import styles from './HalfHours.module.css';

const HEIGHT = 48;
const UNIT_MAX = 12;
/** A box needs this height to be seen as a box; with more runs than fit, a half hour is one solid column. */
const UNIT_MIN = 4;

/** An outline with a gap through it. */
function openBox(x: number, y: number, size: number, low: number): string {
  const half = Math.floor(size / 2);
  return `M${x + half - 1.5} ${y}H${x + 0.5}v${low}H${x + half - 3.5}M${x + half + 2.5} ${y}H${x + size - 0.5}v${low}H${x + half + 0.5}`;
}

/**
 * Runs that ended in each half hour. A run that broke is an open box with a gap through it, on top of
 * the solid ones, so it reads without its colour.
 */
export function HalfHours({
  bins,
  zone,
  edge,
}: {
  bins: readonly SinceBin[];
  zone: string | undefined;
  /** The right end of the axis. */
  edge: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(232);
  const top = Math.max(1, ...bins.map((bin) => bin.done + bin.broke));
  const whole = (HEIGHT - 2) / top;
  const boxes = whole >= UNIT_MIN;
  const unit = boxes ? Math.min(UNIT_MAX, Math.floor(whole)) : whole;
  const step = width / Math.max(1, bins.length);
  const size = Math.floor(step) - 2;
  return (
    <figure
      className={styles.figure}
      role="img"
      aria-label={`Runs that ended, each half hour: ${bins
        .map((bin) => `${clockText(bin.from, zone)} ${bin.done} done${bin.broke ? ` ${bin.broke} broke` : ''}`)
        .join(', ')}`}
    >
      <div ref={ref} aria-hidden="true">
        <svg className={styles.bars} width={width} height={HEIGHT}>
          <path className={styles.base} d={`M0 ${HEIGHT - 0.5}H${width}`} />
          {bins.map((bin, i) => {
            const x = Math.round(i * step);
            if (!boxes) {
              // Never under a few pixels, so that one run among many still shows; the broken ones leave room for that.
              const most = HEIGHT - 2 - (bin.done ? 2 : 0);
              const broke = bin.broke ? Math.min(most, Math.max(5, Math.round(bin.broke * unit))) : 0;
              const done = bin.done ? Math.max(2, Math.min(HEIGHT - 2 - broke, Math.round(bin.done * unit))) : 0;
              return (
                <g key={bin.from}>
                  {done ? <rect className={styles.done} x={x} y={HEIGHT - 1 - done} width={size} height={done} /> : null}
                  {broke ? <path className={styles.broke} d={openBox(x, HEIGHT - 1 - done - broke + 0.5, size, broke - 2)} /> : null}
                </g>
              );
            }
            return (
              <g key={bin.from}>
                {Array.from({ length: bin.done }, (_, n) => (
                  <rect key={n} className={styles.done} x={x} y={HEIGHT - 1 - (n + 1) * unit} width={size} height={unit - 2} />
                ))}
                {Array.from({ length: bin.broke }, (_, n) => {
                  const y = HEIGHT - 1 - (bin.done + n + 1) * unit + 0.5;
                  return (
                    <path
                      key={n}
                      className={styles.broke}
                      d={openBox(x, y, size, unit - 3)}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        <div className={styles.ends}>
          <span>{clockText(bins[0]!.from, zone)}</span>
          <span>last 6 h</span>
          <span>{edge}</span>
        </div>
      </div>
    </figure>
  );
}
