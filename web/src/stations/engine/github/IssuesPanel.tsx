import { pressAction } from '../../../actions/namedActions';
import { Meta, Row, RowList } from '../../../components/kit/kit';
import { staleNote, type DeckIssue } from './deckModel';
import { Mark, MarkShape } from './Mark';
import styles from './panels.module.css';
import { rowHeight } from './RunsPanel';
import { useBox } from './useBox';

/** The scale and the legend under the lanes. */
const WORDS = 48;
const NAME = 88;
const TICKS: [days: number, name: string][] = [
  [0, 'new'],
  [7, '1 w'],
  [30, '1 mo'],
  [90, '3 mo'],
  [365, '1 y'],
];

/** Labels that have the most issues first. An issue with two labels lies in both lanes, as on GitHub. */
export function labelLanes(issues: readonly DeckIssue[], most: number): { label: string; items: DeckIssue[] }[] {
  const lanes = new Map<string, DeckIssue[]>();
  for (const issue of issues) {
    for (const label of issue.labels.length ? issue.labels : ['no label']) {
      lanes.set(label, [...(lanes.get(label) ?? []), issue]);
    }
  }
  return [...lanes]
    .map(([label, items]) => ({ label, items }))
    .sort((a, b) => b.items.length - a.items.length)
    .slice(0, most);
}

/** A year in the width of the panel, with the first weeks drawn wider. */
export const ageAt = (days: number) => Math.min(1, Math.log1p(Math.max(0, days)) / Math.log1p(365));

/** Labels down, age across. The list beside it has the same issues for the keyboard. */
function AgeField({ issues, picked }: { issues: readonly DeckIssue[]; picked: string | null }) {
  const [ref, { width, height: tall }] = useBox<HTMLElement>(520, 0);
  const lanes = labelLanes(issues, 6);
  const LANE = rowHeight(tall - WORDS, lanes.length, 26);
  const hidden = issues.filter((issue) => issue.ageDays === null).length;
  const room = Math.max(120, width - NAME - 24);
  const x = (days: number) => NAME + 12 + Math.round(ageAt(days) * room);
  const height = lanes.length * LANE;
  return (
    <figure ref={ref} className={styles.field} aria-label="Issues by label and age">
      <svg width={width} height={height + 20} aria-hidden="true">
        {TICKS.map(([days, name]) => (
          <g key={name}>
            <path className={styles.guide} d={`M${x(days)} 0V${height}`} />
            <text className={styles.tick} x={x(days)} y={height + 15} data-end={days === 365 || undefined}>
              {name}
            </text>
          </g>
        ))}
        {lanes.map(({ label, items }, row) => {
          const y = row * LANE + LANE / 2;
          return (
            <g key={label}>
              <text className={styles.lane} x="0" y={y + 4}>
                {label.length > 9 ? `${label.slice(0, 8)}…` : label}
                <title>{label}</title>
              </text>
              <path className={styles.rail} d={`M${NAME} ${y}H${width}`} />
              {items
                .filter((issue) => issue.ageDays !== null)
                .map((issue) => (
                  <g
                    key={issue.key}
                    className={styles.dot}
                    onClick={() => pressAction('github.pick', `issue ${issue.key}`)}
                  >
                    <title>{`#${issue.number} ${issue.title}`}</title>
                    <rect className={styles.hit} x={x(issue.ageDays!) - 12} y={y - 12} width="24" height="24" />
                    {picked === issue.key ? (
                      <rect className={styles.chosen} x={x(issue.ageDays!) - 9} y={y - 9} width="18" height="18" />
                    ) : null}
                    <MarkShape state={issue.stale ? 'wait' : issue.stale === null ? 'unknown' : 'pass'} x={x(issue.ageDays!)} y={y} />
                  </g>
                ))}
            </g>
          );
        })}
      </svg>
      <figcaption className={styles.legend}>
        <Mark state="pass" /> moving <Mark state="wait" /> stale
        {hidden ? <span>{`${hidden} of an age that is not known`}</span> : null}
      </figcaption>
    </figure>
  );
}

export function IssuesPanel({
  issues,
  staleAfter,
  picked,
}: {
  issues: readonly DeckIssue[];
  staleAfter: number | null;
  picked: string | null;
}) {
  if (!issues.length) return <Meta>No open issue.</Meta>;
  // Stale ones first, then the ones with the oldest news.
  const list = [...issues].sort((a, b) => (b.idleDays ?? -1) - (a.idleDays ?? -1));
  return (
    <div className={styles.issues}>
      <AgeField issues={issues} picked={picked} />
      <div className={styles.issueList}>
        <Meta>
          {`${issues.length} open · ${staleNote(issues)}${staleAfter === null ? '' : `, no news for ${staleAfter} days`}`}
        </Meta>
        <RowList aria-label="Issues">
          {list.map((issue) => (
            <li key={issue.key}>
              <Row
                title={`#${issue.number} ${issue.title}`}
                trailing={
                  <span className={styles.idle} data-stale={issue.stale || undefined}>
                    {issue.stale ? <Mark state="wait" /> : null}
                    {issue.idleDays === null ? 'news not known' : `${issue.stale ? 'stale' : 'idle'} ${issue.idleDays} d`}
                  </span>
                }
                selected={picked === issue.key}
                data-action="github.pick"
                data-testid={`issue-${issue.number}`}
                onClick={() => pressAction('github.pick', `issue ${issue.key}`)}
              />
            </li>
          ))}
        </RowList>
      </div>
    </div>
  );
}
