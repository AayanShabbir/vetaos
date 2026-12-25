import { pressAction } from '../../../actions/namedActions';
import { Ladder } from '../../../components/deck';
import { useCursor } from '../../../components/deck/cursor';
import { Meta, Row, RowList } from '../../../components/kit/kit';
import { clock, shortSha, type DeckData, type RunMatrix } from './deckModel';
import { Mark, MarkShape } from './Mark';
import styles from './panels.module.css';
import { useBox } from './useBox';

const NAME = 136;
/** Under the middle of the mark, as long as the run took. */
const timeLine = (x: number, y: number, long: number) => `M${(x - long / 2).toFixed(1)} ${y}h${long.toFixed(1)}`;

/** The line of words over the runs and the one under them. */
const WORDS = 56;

/** As high as the panel lets the rows be, so that no room is left over under them. */
export const rowHeight = (height: number, rows: number, least: number, most = 40) =>
  Math.min(most, Math.max(least, Math.floor(height / Math.max(1, rows))));

/**
 * Workflows down, commits across, the newest at the right. The deck's Heatgrid shades numbers and its Strip
 * has no cursor, so this small one draws states and can be pressed.
 */
function Matrix({ matrix, picked }: { matrix: RunMatrix; picked: string | null }) {
  const [ref, { width, height }] = useBox<HTMLElement>(620, 0);
  const { rows, columns } = matrix;
  const count = columns.length;
  const size = Math.min(40, Math.max(18, Math.floor((width - NAME) / Math.max(1, count))));
  const ROW = rowHeight(height - WORDS, rows.length, 22);
  // With room for it, a line under each mark says how long the run took.
  const timed = ROW >= 28;
  const longest = Math.max(1, ...rows.flatMap((row) => row.cells.slice(0, count).map((run) => run?.seconds ?? 0)));
  // A very narrow panel still shows the newest commit.
  const shown = Math.min(count, Math.max(1, Math.floor((width - NAME) / size)));
  // GitHub lists the newest first; time runs to the right here.
  const at = (column: number) => shown - 1 - column;
  const { cell, field } = useCursor({
    label: 'Runs, cursor',
    rows: shown ? rows.length : 0,
    columns: shown,
    locate: (x, y) => {
      const next = { row: Math.floor(y / ROW), column: Math.floor(x / size) };
      return rows[next.row] && next.column >= 0 && next.column < shown ? next : null;
    },
    describe: ({ row, column }) => {
      const line = rows[row]!;
      const run = line.cells[at(column)];
      const sha = shortSha(columns[at(column)]!.sha);
      if (!run) return `${line.workflow}, ${sha}: no run`;
      const time = run.seconds === null ? '' : ` in ${clock(run.seconds)}`;
      return `${line.workflow} on ${line.event}, ${sha}: ${WORD[run.state ?? 'unknown']}${time}`;
    },
  });
  const under = cell ? rows[cell.row]?.cells[at(cell.column)] : null;
  const press = () => under && pressAction('github.pick', `run ${under.id}`);
  return (
    <figure ref={ref} className={styles.matrix} aria-label="Runs by workflow and commit">
      <Meta className={styles.words}>Runs by workflow, the newest commit at the right</Meta>
      <div className={styles.names} style={{ width: NAME, lineHeight: `${ROW}px` }} aria-hidden="true">
        {rows.map((row, i) => (
          <span key={`${row.workflow} ${row.event}`} data-on={cell?.row === i || undefined} style={{ height: ROW }}>
            {row.workflow} <i>{row.event === 'pull_request' ? 'pull' : row.event}</i>
          </span>
        ))}
      </div>
      <div
        {...field}
        className={styles.runs}
        style={{ width: shown * size, height: rows.length * ROW }}
        onClick={press}
        onKeyDown={(event) => (event.key === 'Enter' ? press() : field.onKeyDown(event))}
      >
        <svg width={shown * size} height={rows.length * ROW} aria-hidden="true">
          {rows.map((_, y) => (
            <path key={y} className={styles.rail} d={`M0 ${y * ROW + ROW / 2}h${shown * size}`} />
          ))}
          {rows.flatMap((row, y) =>
            row.cells.slice(0, shown).map((run, column) =>
              run ? (
                <g key={run.id}>
                  {String(run.id) === picked ? (
                    <rect className={styles.chosen} x={at(column) * size + size / 2 - 9} y={y * ROW + ROW / 2 - 9} width="18" height="18" />
                  ) : null}
                  <MarkShape state={run.state ?? 'unknown'} x={at(column) * size + size / 2} y={y * ROW + ROW / 2} />
                  {timed && run.seconds !== null ? (
                    <path className={styles.time} d={timeLine(at(column) * size + size / 2, y * ROW + ROW / 2 + 11, Math.max(2, ((size - 6) * run.seconds) / longest))} />
                  ) : null}
                </g>
              ) : null,
            ),
          )}
          {cell ? (
            <rect className={styles.cursor} x={cell.column * size + size / 2 - 9.5} y={cell.row * ROW + ROW / 2 - 9.5} width="19" height="19" />
          ) : null}
        </svg>
      </div>
      <figcaption className={styles.caption} aria-hidden="true">
        {cell ? field['aria-valuetext'] : `${shown} newest commits${timed ? ' · line: how long it ran' : ''} · jobs read for ${matrix.runsWithJobs} of ${matrix.runsRead} runs`}
      </figcaption>
    </figure>
  );
}

const WORD = { pass: 'passed', fail: 'failed', running: 'running', skipped: 'skipped', unknown: 'state not known' };

export function RunsPanel({
  data,
  repo,
  picked,
}: {
  data: NonNullable<DeckData['actions']['data']>;
  repo: string | null;
  picked: string | null;
}) {
  const matrix = data.matrix.find((one) => one.repo === repo);
  if (!matrix) return <Meta>{`No runs were read for ${repo ?? 'this repository'}.`}</Meta>;
  const slowest = data.slowest?.filter((job) => job.repo === repo).slice(0, 5) ?? null;
  const flaky = data.flaky?.filter((job) => job.repo === repo) ?? null;
  return (
    <div className={styles.actions}>
      {matrix.rows.length ? <Matrix matrix={matrix} picked={picked} /> : <Meta>No workflow has run yet.</Meta>}
      <div className={styles.slow}>
        {slowest?.length ? (
          <Ladder
            label="Slowest jobs, minutes"
            names={['median', 'slowest']}
            format={clock}
            rows={slowest.map((job) => ({
              id: `${job.workflow} ${job.job}`,
              label: job.job,
              value: job.median,
              pair: job.max,
            }))}
          />
        ) : (
          <Meta>{slowest ? 'No finished job to time.' : 'Slowest jobs: not known.'}</Meta>
        )}
      </div>
      <div className={styles.flaky}>
        <Meta>Failed, then passed on the same commit</Meta>
        {flaky?.length ? (
          <RowList aria-label="Flaky jobs">
            {flaky.map((job) => (
              <li key={`${job.failedRunId} ${job.job}`}>
                <Row
                  title={job.tests?.[0]?.text ?? `${job.workflow} · ${job.job}`}
                  trailing={<Mark state="wait" label="flaky" />}
                  meta={`${job.tests?.length ? `${job.workflow} ${job.job} · ` : ''}failed ${job.failures} ${job.failures === 1 ? 'time' : 'times'} · ${shortSha(job.sha)}`}
                  selected={picked === String(job.failedRunId)}
                  data-action="github.pick"
                  onClick={() => pressAction('github.pick', `run ${job.failedRunId}`)}
                />
              </li>
            ))}
          </RowList>
        ) : (
          <Meta>{flaky ? 'No flaky job in these runs.' : 'Flaky jobs: not known.'}</Meta>
        )}
      </div>
    </div>
  );
}
