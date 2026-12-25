import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { pressAction } from '../../../actions/namedActions';
import { BigNumber, Truth, type Source } from '../../../components/deck';
import { useCursor } from '../../../components/deck/cursor';
import { useStill } from '../../../components/deck/hooks';
import { Btn, Meta } from '../../../components/kit/kit';
import { Ago } from './Ago';
import {
  checkColumns,
  dayOf,
  frontOf,
  shortSha,
  stationsOf,
  verdictOf,
  type DeckPull,
  type Unreleased,
  type Verdict,
} from './deckModel';
import { Mark, MarkShape } from './Mark';
import styles from './MergeLine.module.css';
import { mergeLineLayout } from './mergeLineLayout';
import { useBox } from './useBox';

const STATION_OF: Record<Verdict['tone'], Parameters<typeof Mark>[0]['state']> = {
  ok: 'pass',
  run: 'running',
  wait: 'wait',
  fail: 'fail',
  idle: 'unknown',
  ready: 'ready',
};

/** The mark and the word. It glitches once when the pull request breaks while it is on the screen. */
export function Verdicts({ verdict }: { verdict: Verdict }) {
  const still = useStill();
  const [seen, setSeen] = useState({ tone: verdict.tone, broke: false });
  if (seen.tone !== verdict.tone) setSeen({ tone: verdict.tone, broke: verdict.tone === 'fail' });
  return (
    <span className={styles.verdict} data-tone={verdict.tone} data-broke={(seen.broke && !still) || undefined}>
      <Mark state={/draft|closed/.test(verdict.word) ? 'open' : STATION_OF[verdict.tone]} />
      {verdict.word}
    </span>
  );
}

const URGENT: Record<Verdict['tone'], number> = { fail: 0, ready: 1, wait: 2, run: 3, idle: 4, ok: 5 };

/** The most urgent ones get the room. Then the ones that left `main` first lie lowest, as in a git graph. */
function laneOrder(pulls: readonly DeckPull[], from: number, lanes: number): DeckPull[] {
  const ranked = [...pulls].sort((a, b) => URGENT[verdictOf(a).tone] - URGENT[verdictOf(b).tone]);
  return ranked.slice(from, from + lanes).sort((a, b) => (a.behind ?? -1) - (b.behind ?? -1));
}

function Facts({
  pulls,
  known,
  open,
  line,
}: {
  pulls: readonly DeckPull[];
  known: boolean;
  open: boolean;
  /** Given when there is height for the second number. */
  line: Unreleased | null;
}) {
  const count = (tone: Verdict['tone']) => pulls.filter((pull) => verdictOf(pull).tone === tone).length;
  const drafts = pulls.filter((pull) => verdictOf(pull).word === 'draft').length;
  const lines: [Verdict['tone'], number, string][] = [
    ['fail', count('fail'), 'failed'],
    ['wait', count('wait'), 'waiting'],
    ['run', count('run'), 'running'],
    ['idle', drafts, 'draft'],
    ['idle', count('idle') - drafts, 'not known'],
  ];
  return (
    <div className={styles.facts}>
      <BigNumber label="Can merge now" value={known ? count('ready') : null} />
      {known && open
        ? lines
            .filter(([, many]) => many > 0)
            .map(([tone, many, word]) => <Verdicts key={word} verdict={{ tone, word: `${many} ${word}` }} />)
        : null}
      {!known ? <Meta>No pull request is shown.</Meta> : open ? null : <Meta>{pulls.length ? 'None open · recent' : 'No pull requests'}</Meta>}
      {line ? (
        <div className={styles.second}>
          <BigNumber label={line.tag ? `On ${line.branch} since ${line.tag}` : `On ${line.branch}, not released`} value={line.count} unit="commits" />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The hero: every open pull request on its way to `main`. It leaves `main` where it was branched off, runs
 * through its checks, review and conflicts, and stops where it is stuck. Below it lies what is on `main`
 * and not released.
 */
export function MergeLine({
  pulls,
  known,
  open,
  line,
  lineSource,
  sameSource,
  picked,
  day,
  page,
  from,
  missing,
}: {
  pulls: readonly DeckPull[];
  known: boolean;
  open: boolean;
  line: Unreleased | null;
  lineSource: Source;
  /** The frame already says what the source of the lower line is. */
  sameSource: boolean;
  picked: { kind: string; id: string } | null;
  day: string | null;
  page: number;
  from: string | null;
  /** Given when nothing at all is known: what is missing, and why. It stands inside the empty way. */
  missing?: ReactNode;
}) {
  const [ref, box] = useBox<HTMLDivElement>(880, 480);
  const commits = useMemo(() => line?.commits ?? [], [line]);
  const at = useMemo(
    () => mergeLineLayout(box.width, box.height, pulls.length, commits.length, Math.max(0, ...pulls.map((pull) => pull.behind ?? 0))),
    [box, pulls, commits.length],
  );
  const first = pulls.length > at.lanes ? (page * at.lanes) % pulls.length : 0;
  const lanes = laneOrder(pulls, first, at.lanes);
  const columns = checkColumns(pulls, at.checks);
  const heads = [...(known ? columns.names : ['checks']), ...(columns.rest.length ? [`+${columns.rest.length}`] : []), 'review', 'conflicts', 'merge'];
  const slot = (index: number) => at.slot(index, heads.length);
  const letters = Math.floor(at.gates / heads.length / 7.25);
  const roomy = at.laneHeight >= 68;
  const spacious = at.gates >= 720;
  // Room for the second number between the first one and the line of main.
  const tall = box.height >= 440;

  const shown = commits.slice(0, at.commits);
  const oldest = at.commitX(shown.length);
  const cut = line !== null && (line.count === null || line.count > shown.length);
  const whole = !cut && shown.length > 0;
  // The words start under the tag when there is room for them before the name of the branch.
  const words = whole && at.now - oldest > 150 ? oldest : 0;
  // Oldest at the left, as on the line.
  const commitAt = (column: number) => shown[shown.length - 1 - column];
  const { cell, field } = useCursor({
    label: 'Commits on main that are not released, cursor',
    rows: shown.length ? 1 : 0,
    columns: shown.length,
    locate: (x) => {
      const column = Math.round((x - 8) / at.step);
      return column >= 0 && column < shown.length ? { row: 0, column } : null;
    },
    describe: ({ column }) => {
      const commit = commitAt(column);
      return commit ? `${shortSha(commit.sha)}, ${commit.kind}: ${commit.title}` : 'no commit';
    },
  });
  const under = cell ? commitAt(cell.column) : undefined;

  const move = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-lane]')];
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };

  return (
    <div ref={ref} className={styles.field} data-known={known}>
      <svg className={styles.drawing} width={box.width} height={box.height} aria-hidden="true">
        {/* The way back to main, the same for all. */}
        <path className={styles.ahead} d={`M${at.now} ${at.trunk}H${at.bus}`} />
        {lanes.length ? <path className={styles.ahead} d={`M${at.bus} ${at.laneLine(0)}V${at.trunk}`} /> : null}
        {heads.map((name, index) =>
          lanes.length || !known ? (
            <g key={name}>
              <path className={styles.guide} d={`M${slot(index)} 24V${at.laneLine(Math.max(0, lanes.length - 1))}`} />
              <text className={styles.head} x={slot(index)} y={14}>
                {name.length > letters ? `${name.slice(0, Math.max(1, letters - 1))}…` : name}
                <title>{name}</title>
              </text>
            </g>
          ) : null,
        )}

        {/* Nothing could be read: the way every pull request has to go, with no answer at any place. */}
        {known ? null : (
          <g>
            <path className={styles.rest} d={`M${at.now} ${at.trunk}V${at.laneLine(0) + 8}L${at.now + 8} ${at.laneLine(0)}H${at.bus}V${at.trunk}`} />
            {heads.map((name, index) => (
              <g key={name}>
                <MarkShape state="unknown" x={slot(index)} y={at.laneLine(0)} />
                <text className={styles.word} data-state="unknown" x={slot(index)} y={at.laneLine(0) + 22}>
                  {STATION_WORD.unknown}
                </text>
              </g>
            ))}
          </g>
        )}

        {lanes.map((pull, index) => {
          const y = at.laneLine(index);
          const stations = stationsOf(pull, columns);
          const front = frontOf(stations);
          const { tone } = verdictOf(pull);
          const x = pull.behind === null ? at.now + 12 : at.branchX(pull.behind);
          const before = front > 0 ? slot(front - 1) : pull.behind === null ? x : Math.max(x + 8, at.now);
          const start = pull.behind === null ? `M${x} ${y}` : `M${x} ${at.trunk}V${y + 8}L${x + 8} ${y}`;
          const home = tone === 'ready' || pull.state === 'merged';
          return (
            <g key={pull.key} data-tone={tone} data-on={picked?.id === pull.key || undefined}>
              <path className={pull.behind === null ? styles.rest : styles.done} d={`${start}H${before}`} />
              <path className={stations[front]!.state === 'unknown' ? styles.rest : styles.next} d={`M${before} ${y}H${slot(front)}`} />
              {home ? (
                <path className={styles.home} d={`M${slot(front)} ${y}H${at.bus - 8}L${at.bus} ${y + 8}V${at.trunk - 8}L${at.bus - 8} ${at.trunk}H${at.now + 14}`} />
              ) : (
                <path className={styles.rest} d={`M${slot(front)} ${y}H${at.bus}`} />
              )}
              {pull.behind === null ? <MarkShape state="unknown" x={x} y={y} /> : null}
              {stations.map((station, i) => (
                <g key={station.name}>
                  <MarkShape state={station.state} x={slot(i)} y={y} />
                  {roomy ? (
                    <text className={styles.word} data-state={station.state} x={slot(i)} y={y + 22}>
                      {STATION_WORD[station.state]}
                    </text>
                  ) : null}
                </g>
              ))}
            </g>
          );
        })}

        {/* main, from the last release to its newest commit */}
        {line ? (
          <>
            <path className={styles.trunk} d={`M${whole ? oldest : 8} ${at.trunk}H${at.now}`} />
            {cut ? <path className={styles.gap} d={`M${oldest - 2} ${at.trunk - 7}l-4 14m5 0l4 -14`} /> : null}
            <path className={styles.tag} d={`M${whole ? oldest : 8} ${at.trunk - 9}v18`} />
          </>
        ) : (
          <path className={styles.ahead} d={`M8 ${at.trunk}H${at.now}`} />
        )}
        {shown.map((commit, i) => (
          <rect
            key={commit.sha}
            className={styles.commit}
            data-who={commit.kind}
            data-on={(picked?.kind === 'commit' && picked.id === commit.sha) || (day !== null && dayOf(commit.at) === day) || undefined}
            x={at.commitX(i) - 3.5}
            y={at.trunk - 3.5}
            width="7"
            height="7"
          />
        ))}
        {lanes.some((pull) => verdictOf(pull).tone === 'ready') ? (
          <path className={styles.arrow} d={`M${at.now + 20} ${at.trunk - 5}l-7 5l7 5z`} />
        ) : null}
        {line && shown.length ? (
          <rect className={styles.newest} x={at.now - 7.5} y={at.trunk - 7.5} width="15" height="15" />
        ) : null}
      </svg>

      <Facts pulls={pulls} known={known} open={open} line={tall ? line : null} />

      {known && lanes.length ? (
        <div role="group" aria-label={open ? 'Open pull requests' : 'Recent pull requests'} onKeyDown={move}>
          {lanes.map((pull, index) => {
            const verdict = verdictOf(pull);
            const on = picked?.id === pull.key;
            const y = at.laneLine(index) - 32;
            return (
              <Btn
                key={pull.key}
                variant="quiet"
                className={styles.lane}
                style={{ left: at.now + 8, top: y - 3, height: roomy ? 62 : 45 }}
                aria-pressed={on}
                aria-label={`#${pull.number} ${pull.title}: ${verdict.word}. ${stationsOf(pull, columns)
                  .map((s) => s.word)
                  .join(', ')}`}
                data-lane=""
                data-testid={`pull-pick-${pull.number}`}
                onClick={() => pressAction('github.pick', `pull ${pull.key}`)}
              >
                <span className={styles.title}>
                  <b>#{pull.number}</b> {pull.title}
                </span>
                <span className={styles.age}>
                  {spacious && pull.behind ? `${pull.behind} behind · ` : ''}
                  {pull.ageDays !== null ? (pull.ageDays ? `${pull.ageDays} d` : 'today') : pull.updatedAt ? <Ago at={pull.updatedAt} /> : 'age not known'}
                </span>
                <Verdicts verdict={verdict} />
              </Btn>
            );
          })}
        </div>
      ) : null}
      {pulls.length > at.lanes ? (
        <Btn
          className={styles.more}
          style={{ left: at.now + 16, top: at.laneTop(at.lanes) + 2 }}
          onClick={() => pressAction('github.moreLanes')}
          data-action="github.moreLanes"
        >
          {`${lanes.length} of ${pulls.length} shown · next`}
        </Btn>
      ) : null}

      {missing ? (
        <div className={styles.missing} style={{ left: at.now, top: at.laneLine(0) + 32, width: at.bus - at.now, height: at.trunk - at.laneLine(0) - 32 }}>
          {missing}
        </div>
      ) : null}

      {/* What is on main and not released */}
      <div className={styles.release} style={{ top: at.trunk - 38, left: 0 }}>
        {line && !tall ? (
          <span>
            <b>{line.count ?? 'Not known how many'}</b> not released
          </span>
        ) : null}
      </div>
      {shown.length ? (
        <div
          {...field}
          className={styles.cursor}
          style={{ left: at.commitX(shown.length - 1) - 8, top: at.trunk - 12, width: (shown.length - 1) * at.step + 16 }}
          onClick={() => under && pressAction('github.pick', `commit ${under.sha}`)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && under) pressAction('github.pick', `commit ${under.sha}`);
            else field.onKeyDown(event);
          }}
        >
          {cell ? <span className={styles.box} style={{ left: cell.column * at.step }} /> : null}
        </div>
      ) : null}
      <div className={styles.under} style={{ top: at.trunk + 14 }}>
        <span className={styles.tagName} style={{ left: words, width: at.now - 32 - words }}>
          {!line ? (
            `Commits on main: not known`
          ) : line.tag ? (
            <>
              {line.tag} <Ago at={line.publishedAt} from={from} />
            </>
          ) : line.hasRelease ? (
            'release not known'
          ) : (
            'no release yet'
          )}
        </span>
        {line ? <span className={styles.nowName} style={{ left: at.now }}>{line.branch}</span> : null}
        <span className={styles.nextName}>{lanes.length ? 'merges into main' : ''}</span>
      </div>
      <div className={styles.readout} style={{ top: at.trunk + 34 }}>
        {under ? (
          <span className={styles.reading} aria-hidden="true">
            {shortSha(under.sha)} {under.title} · {under.kind} · <Ago at={under.at} from={from} />
          </span>
        ) : (
          <>
            {shown.length ? (
              <span className={styles.key} aria-hidden="true">
                <i data-who="person" /> person <i data-who="agent" /> agent
              </span>
            ) : null}
            {sameSource ? null : <Truth source={lineSource} />}
          </>
        )}
      </div>
    </div>
  );
}

const STATION_WORD: Record<Parameters<typeof Mark>[0]['state'], string> = {
  pass: 'passed',
  fail: 'failed',
  running: 'running',
  skipped: 'not run',
  wait: 'waiting',
  open: '',
  ready: 'ready',
  unknown: 'not known',
};
