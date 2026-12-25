import type { NamedAction } from '../../../actions/namedActions';
import { ActionButton } from '../../../actions/ActionButton';
import { useWidth } from '../../../components/deck/hooks';
import { Meta } from '../../../components/kit/kit';
import { daysBetween, type VaultIndex } from '../vault';
import styles from './Timeline.module.css';

const LETTER = 7.25;
const LANE = 20;
const LANES = 3;
/** The line of time stands a little under the last lane, so a mark on it touches no name. */
const AXIS = LANES * LANE + 8;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Where each name fits: the first lane that is free at that point. Without room only the mark stays. */
export function laneNames(at: readonly { x: number; wide: number }[], width: number) {
  const ends = Array.from({ length: LANES }, () => -Infinity);
  // From the newest back, so the latest decisions keep their names.
  const places = at.map(() => null as { lane: number; left: boolean } | null);
  const starts = ends.map(() => Infinity);
  for (let i = at.length - 1; i >= 0; i -= 1) {
    const { x, wide } = at[i]!;
    const left = x + wide > width;
    const from = left ? x - wide : x;
    const to = left ? x : x + wide;
    const lane = starts.findIndex((start) => to + 12 <= start);
    if (lane < 0 || from < 0) continue;
    starts[lane] = from;
    places[i] = { lane, left };
  }
  return places;
}

/** Every decision on one line of time. A decision that was replaced is hollow and says by what. */
export function Timeline({
  index,
  action,
  chosen,
}: {
  index: VaultIndex;
  action: NamedAction;
  chosen: string | null;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const { decisions, byId, vault } = index;
  if (!decisions.length) return <Meta>No decisions in this vault.</Meta>;
  const from = `${decisions[0]!.decided!.slice(0, 7)}-01`;
  const span = Math.max(30, daysBetween(from, vault.today));
  const place = (day: string) => 8 + (daysBetween(from, day) / span) * (width - 24);
  const marks = decisions.map((note) => ({
    x: place(note.decided!),
    wide: note.title.length * LETTER + 22,
  }));
  const names = laneNames(marks, width);
  const replaced = decisions.filter((note) => note.replacedBy);
  const months: { x: number; text: string }[] = [];
  const [year, month] = from.split('-').map(Number) as [number, number];
  for (let i = 0; ; i += 1) {
    const m = (month - 1 + i) % 12;
    const y = year + Math.floor((month - 1 + i) / 12);
    const day = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    if (day > vault.today) break;
    months.push({ x: place(day), text: m === 0 || i === 0 ? `${MONTHS[m]} ${y}` : MONTHS[m]! });
  }
  const every = Math.ceil(76 / ((width - 24) / months.length));
  return (
    <section
      className={styles.timeline}
      aria-label="Decisions over time"
      data-testid="knowledge-decisions"
    >
      <div className={styles.head}>
        <h3>Decisions</h3>
        <Meta>{decisions.length} taken</Meta>
        <Meta>{replaced.length} replaced</Meta>
      </div>
      <div ref={ref} className={styles.lanes} style={{ height: AXIS + 24 }}>
        <svg width={width} height={AXIS + 24} aria-hidden="true">
          <path className={styles.axis} d={`M0 ${AXIS + 0.5}h${width}`} />
          <path
            className={styles.tick}
            d={months
              .map(({ x }, i) => `M${Math.round(x) + 0.5} ${AXIS}v${i % every ? 3 : 6}`)
              .join('')}
          />
          {decisions.map((note, i) => {
            const next = note.replacedBy ? byId.get(note.replacedBy) : undefined;
            const x = Math.round(marks[i]!.x) + 0.5;
            const spot = names[i];
            const y = spot ? spot.lane * LANE + 10 : AXIS;
            return (
              <g key={note.id} data-on={chosen === note.id || undefined} className={styles.stem}>
                <path d={`M${x} ${y}V${AXIS}`} />
                {next?.decided ? (
                  <path
                    className={styles.replaced}
                    d={`M${x} ${AXIS - 3.5 - (replaced.indexOf(note) % 2) * 3}H${Math.round(place(next.decided))}`}
                  />
                ) : null}
              </g>
            );
          })}
          {months.map(({ x, text }, i) =>
            i % every || x > width - 100 ? null : (
              <text key={text + i} x={Math.round(x) + 4} y={AXIS + 20}>
                {text}
              </text>
            ),
          )}
          <text x={width - 2} y={AXIS + 20} textAnchor="end">
            today
          </text>
          <path
            className={styles.today}
            d={`M${Math.round(place(vault.today)) + 0.5} 0V${AXIS + 6}`}
          />
        </svg>
        <ol className={styles.names}>
          {decisions.map((note, i) => {
            const spot = names[i];
            const next = note.replacedBy ? byId.get(note.replacedBy)?.title : undefined;
            const words = `${note.decided}: ${note.title}${next ? `, replaced by ${next}` : ''}`;
            const x = marks[i]!.x;
            return (
              <li key={note.id}>
                <ActionButton
                  className={styles.name}
                  style={{
                    left: spot?.left ? undefined : Math.round(x) - 6,
                    right: spot?.left ? Math.round(width - x) - 6 : undefined,
                    top: spot ? spot.lane * LANE : AXIS - 6,
                  }}
                  action={action}
                  arg={`decision:${note.id}`}
                  title={words}
                  aria-label={words}
                  aria-current={chosen === note.id ? 'true' : undefined}
                  data-bare={spot ? undefined : ''}
                  data-left={spot?.left || undefined}
                  data-replaced={note.replacedBy ? '' : undefined}
                >
                  <svg viewBox="0 0 10 10" aria-hidden="true">
                    <path d="M5 1l4 4-4 4-4-4z" />
                  </svg>
                  {spot ? <span>{note.title}</span> : null}
                </ActionButton>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
