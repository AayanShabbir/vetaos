import { useMemo } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { ageText } from '../../../components/deck/format';
import { useNow } from '../../../components/deck/hooks';
import { Btn } from '../../../components/kit/kit';
import { Facts, PaneLayout, useActions, useBox, useLocalSource, type PaneProps } from '../parts';
import { answeredCount, useSources, type SourceLine } from '../sources';
import styles from './Connections.module.css';

const WORDS: Record<SourceLine['state'], { glyph: string; word: string }> = {
  connected: { glyph: '●', word: 'Connected' },
  old: { glyph: '◆', word: 'Old answer' },
  denied: { glyph: '▲', word: 'Refused' },
  'not connected': { glyph: '○', word: 'Not connected' },
  unknown: { glyph: '◌', word: 'Not known' },
};

/** Ages on a scale where each step is about ten times the one before. */
const MARKS = [
  { ms: 1_000, label: 'now' },
  { ms: 10_000, label: '10 s' },
  { ms: 60_000, label: '1 min' },
  { ms: 600_000, label: '10 min' },
  { ms: 3_600_000, label: '1 h' },
  { ms: 86_400_000, label: '1 d' },
] as const;
const FAR = MARKS[MARKS.length - 1]!.ms;
const along = (ms: number) => Math.log10(Math.min(FAR, Math.max(1_000, ms)) / 1_000) / Math.log10(FAR / 1_000);

const NAME = 232;
const NEVER = 112;

/** One line for each source: a closed contact where an answer came through, an open one where none ever did. */
function Board({ lines, now }: { lines: readonly SourceLine[]; now: number }) {
  const [ref, box] = useBox(760, 560);
  const { width, height } = box;
  const foot = 28;
  const pitch = (height - foot) / lines.length;
  const start = NAME + 72;
  const span = Math.max(80, width - start - NEVER);
  return (
    <div ref={ref} className={styles.board}>
      <svg width={width} height={height} aria-hidden="true">
        {MARKS.map((mark) => (
          <g key={mark.label}>
            <path className={styles.grid} d={`M${Math.round(start + along(mark.ms) * span) + 0.5} 0V${height - foot}`} />
            <text className={styles.scale} x={start + along(mark.ms) * span} y={height - 6} textAnchor={mark.ms === 1_000 ? 'start' : 'middle'}>
              {mark.label}
            </text>
          </g>
        ))}
        <text className={styles.scale} x={width} y={height - 6} textAnchor="end">
          never
        </text>
        <path className={styles.bus} d={`M${NAME + 0.5} ${pitch / 2}V${height - foot - pitch / 2}`} />
        {lines.map((line, index) => {
          const y = Math.round((index + 0.5) * pitch) + 0.5;
          const age = line.answeredAt === null ? null : Math.max(0, now - Date.parse(line.answeredAt));
          const x = age === null ? width - 4 : start + along(age) * span;
          const said = line.answeredAt === null ? null : ageText(line.answeredAt, now);
          return (
            <g key={line.id} data-state={line.state}>
              <text className={styles.name} x={NAME - 16} y={y - 2} textAnchor="end">
                {line.name.replace(/ (via|\().*$/, '')}
              </text>
              <text className={styles.gives} x={NAME - 16} y={y + 14} textAnchor="end">
                {line.gives}
              </text>
              {/* The contact: a blade that closes the gap, or stands open. */}
              <path className={styles.wire} d={`M${NAME} ${y}h16M${NAME + 48} ${y}h${Math.max(0, x - NAME - 48)}`} />
              <path className={styles.blade} d={age === null ? `M${NAME + 16} ${y}l28 -16` : `M${NAME + 16} ${y}h32`} />
              <circle className={styles.pin} cx={NAME + 16} cy={y} r="2.5" />
              <circle className={styles.pin} cx={NAME + 48} cy={y} r="2.5" />
              {age === null ? null : (
                <>
                  <path className={styles.hit} d={`M${x} ${y - 12}V${y + 12}`} />
                  <text className={styles.said} x={x + 12} y={y - 8}>
                    {line.state === 'old' ? '◆ ' : ''}
                    {said ? `answered ${said} ago` : 'time not known'}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function Connections(pane: PaneProps) {
  const now = useNow();
  const local = useLocalSource();
  const { lines, reread } = useSources();
  const again = useMemo<NamedAction>(
    () => ({ name: 'settings.sources.reread', label: () => 'Read the sources again', run: reread }),
    [reread],
  );
  useActions(useMemo(() => [again], [again]));

  const answered = answeredCount(lines);
  const newest = lines.map((line) => line.answeredAt).filter((at) => at !== null).sort().pop() ?? null;
  const source: Source = newest ? { state: 'live', asOf: newest } : { state: 'unknown', asOf: null, reason: 'No source has answered' };

  return (
    <PaneLayout
      pane={pane}
      controlsSource={local}
      controls={
        <>
          <p className={styles.note} data-testid="settings-connections-note">
            A source counts as connected after it has answered. Those without a reader cannot be switched on here.
          </p>
          <ul className={styles.list} data-testid="settings-connection-list">
            {lines.map((line) => (
              <li key={line.id} data-testid={`settings-connection-${line.id}`} data-status={line.state}>
                <span>{line.name}</span>
                <span className={styles.state} data-state={line.state}>
                  <span aria-hidden="true">{WORDS[line.state].glyph}</span> {WORDS[line.state].word}
                </span>
                {line.reason ? <span className={styles.reason}>{line.reason}</span> : null}
              </li>
            ))}
          </ul>
        </>
      }
      hero={
        <Panel
          hero
          title="Who answers, and when they last did"
          source={source}
          actions={
            <Btn action={again} data-testid="settings-sources-reread">
              Read again
            </Btn>
          }
        >
          <p className={styles.sum}>
            <strong>
              {answered} of {lines.length}
            </strong>
            <span>have answered in this session</span>
          </p>
          <Board lines={lines} now={now} />
          <div className="sr-only">
            <Facts
              testId="settings-sources-text"
              rows={lines.map((line) => ({
                id: line.id,
                label: line.name,
                value: line.answeredAt ? `answered ${ageText(line.answeredAt, now) ?? 'at a time not known'} ago` : 'never answered',
              }))}
            />
          </div>
        </Panel>
      }
    />
  );
}
