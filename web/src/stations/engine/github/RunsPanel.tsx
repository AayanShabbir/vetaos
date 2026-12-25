import { pressAction } from '../../../actions/namedActions';
import { Ladder } from '../../../components/deck';
import { useCursor } from '../../../components/deck/cursor';
import { useWidth } from '../../../components/deck/hooks';
import { Meta, Row, RowList } from '../../../components/kit/kit';
import { clock, shortSha, type DeckData, type RunMatrix } from './deckModel';
import { Mark, MarkShape } from './Mark';
import styles from './panels.module.css';

const ROW = 22;
const NAME = 136;

/**
 * Workflows down, commits across, the newest at the right. The deck's Heatgrid shades numbers and its Strip
 * has no cursor, so this small one draws states and can be pressed.
 */
function Matrix({ matrix, picked }: { matrix: RunMatrix; picked: string | null }) {
  const [ref, width] = useWidth<HTMLDivElement>(620);
  const { rows, columns } = matrix;
  const count = columns.length;
  const size = Math.min(40, Math.max(18, Math.floor((width - NAME) / Math.max(1, count))));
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
      <div className={styles.names} style={{ width: NAME }} aria-hidden="true">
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
                    <rect className={styles.chosen} x={at(column) * size + size / 2 - 9} y={y * ROW + 2} width="18" height="18" />
                  ) : null}
                  <MarkShape state={run.state ?? 'unknown'} x={at(column) * size + size / 2} y={y * ROW + ROW / 2} />
                </g>
              ) : null,
            ),
          )}
          {cell ? (
            <rect className={styles.cursor} x={cell.column * size + size / 2 - 9.5} y={cell.row * ROW + 1.5} width="19" height="19" />
          ) : null}
        </svg>
      </div>
      <figcaption className={styles.caption} aria-hidden="true">
        {cell ? field['aria-valuetext'] : `${shown} newest commits, the newest at the right · jobs read for ${matrix.runsWithJobs} of ${matrix.runsRead} runs`}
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
