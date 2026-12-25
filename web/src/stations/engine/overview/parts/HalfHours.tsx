import { useWidth } from '../../../../components/deck/hooks';
import { clockText, type SinceBin } from '../overviewRuns';
import styles from './HalfHours.module.css';

const HEIGHT = 48;
const UNIT_MAX = 12;

/**
 * Runs that ended in each half hour. A run that broke is an open box with a gap through it, on top of
 * the solid ones, so it reads without its colour.
 */
export function HalfHours({ bins, zone }: { bins: readonly SinceBin[]; zone: string | undefined }) {
  const [ref, width] = useWidth<HTMLDivElement>(232);
  const top = Math.max(1, ...bins.map((bin) => bin.done + bin.broke));
  const unit = Math.min(UNIT_MAX, Math.floor((HEIGHT - 2) / top));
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
            return (
              <g key={bin.from}>
                {Array.from({ length: bin.done }, (_, n) => (
                  <rect key={n} className={styles.done} x={x} y={HEIGHT - 1 - (n + 1) * unit} width={size} height={unit - 2} />
                ))}
                {Array.from({ length: bin.broke }, (_, n) => {
                  const y = HEIGHT - 1 - (bin.done + n + 1) * unit + 0.5;
                  const low = unit - 3;
                  const half = Math.floor(size / 2);
                  return (
                    <path
                      key={n}
                      className={styles.broke}
                      d={`M${x + half - 1.5} ${y}H${x + 0.5}v${low}H${x + half - 3.5}M${x + half + 2.5} ${y}H${x + size - 0.5}v${low}H${x + half + 0.5}`}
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
          <span>now</span>
        </div>
      </div>
    </figure>
  );
}
