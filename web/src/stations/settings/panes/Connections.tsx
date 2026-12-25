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
  silent: { glyph: '◆', word: 'No answer now' },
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

const NAME = 248;
const FOOT = 28;

/** Its last answer still counts: the line is closed. */
const isOpen = (line: SourceLine) => line.state !== 'connected' && line.state !== 'old';

/** What happened last, and when it last answered, in one line. */
function say(line: SourceLine, now: number): string {
  if (line.answeredAt === null) return line.reason ?? 'Never answered';
  const age = ageText(line.answeredAt, now);
  const when = age ? `answered ${age} ago` : 'answered at a time not known';
  return isOpen(line) ? `${line.reason ?? 'No answer now'} · last ${when}` : when;
}

type Told = SourceLine & { x: number | null; said: string };

/** What the board prints for each line now. Marks stand on whole pixels: until one has moved that far, nothing is painted. */
function tell(lines: readonly SourceLine[], now: number, start: number, span: number): Told[] {
  return lines.map((line) => {
    const said = say(line, now);
    if (line.answeredAt === null) return { ...line, x: null, said };
    const age = Math.max(0, now - Date.parse(line.answeredAt));
    const mark = line.state === 'old' || line.state === 'silent' ? '◆ ' : '';
    return { ...line, x: Math.round(start + along(age) * span), said: mark + said };
  });
}

/** One line for each reader: a closed contact where an answer came through, an open one, with its reason, where none did. */
function Board({ lines, now }: { lines: readonly SourceLine[]; now: number }) {
  const [ref, box] = useBox(760, 440);
  const { width, height } = box;
  const start = NAME + 72;
  // On a narrow board the scale takes the whole width: the words of an old answer then stand before their mark.
  const span = Math.max(80, width - start - (width < 960 ? 24 : 176));
  const told = tell(lines, now, start, span);
  const pitch = (height - FOOT) / lines.length;
  return (
    <div ref={ref} className={styles.board} style={{ minHeight: lines.length * 48 + FOOT }}>
      <svg width={width} height={height} aria-hidden="true">
        {MARKS.map((mark) => (
          <g key={mark.label}>
            <path className={styles.grid} d={`M${Math.round(start + along(mark.ms) * span) + 0.5} 0V${height - FOOT}`} />
            <text
              className={styles.scale}
              x={Math.round(start + along(mark.ms) * span)}
              y={height - 6}
              textAnchor={mark.ms === 1_000 ? 'start' : 'middle'}
            >
              {mark.label}
            </text>
          </g>
        ))}
        <text className={styles.scale} x={NAME - 16} y={height - 6} textAnchor="end">
          Time since its last answer
        </text>
        <path className={styles.bus} d={`M${NAME + 0.5} ${Math.round(pitch / 2)}V${Math.round(height - FOOT - pitch / 2)}`} />
        {told.map((line, index) => {
          const y = Math.round((index + 0.5) * pitch) + 0.5;
          const words = line.said.length * 7.3 + 24;
          // An answer long ago has its words before the mark: after it they would leave the board.
          const before = line.x !== null && line.x + words > width;
          // Two facts are too long to stand at the mark: they go under the line, from its start.
          const under = line.x !== null && isOpen(line);
          const at = line.x === null || under ? start : line.x + (before ? -12 : 12);
          return (
            <g key={line.id} data-state={line.state}>
              <text className={styles.name} x={NAME - 16} y={y - 2} textAnchor="end">
                {line.name}
              </text>
              <text className={styles.gives} x={NAME - 16} y={y + 14} textAnchor="end">
                {line.gives}
              </text>
              <path className={styles.wire} d={`M${NAME} ${y}h16${line.x === null ? '' : `M${NAME + 48} ${y}H${line.x}`}`} />
              <path className={styles.blade} d={`M${NAME + 16} ${y}${isOpen(line) ? 'l28 -16' : 'h32'}`} />
              <circle className={styles.pin} cx={NAME + 16} cy={y} r="2.5" />
              <circle className={styles.pin} cx={NAME + 48} cy={y} r="2.5" />
              {line.x === null ? null : <path className={styles.hit} d={`M${line.x} ${y - 12}V${y + 12}`} />}
              <text
                className={line.x === null ? styles.why : styles.said}
                x={at}
                y={line.x === null ? y + 4 : under ? y + 26 : y - 8}
                textAnchor={before && !under ? 'end' : 'start'}
              >
                {line.said}
              </text>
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

  const readers = lines.filter((line) => !line.planned);
  const later = lines.filter((line) => line.planned);
  const answered = answeredCount(lines);
  const silent = lines.filter((line) => line.answeredAt !== null && isOpen(line)).length;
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
                <span className="sr-only">{line.reason}</span>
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
              {answered} of {readers.length}
            </strong>
            <span>
              readers have answered in this session
              {silent > 0 ? <span className={styles.silent}> ◆ {silent} not the last time</span> : null}
            </span>
          </p>
          <Board lines={readers} now={now} />
          <h3 className={styles.laterHead}>No reader is built for these {later.length} yet</h3>
          <ul className={styles.later}>
            {later.map((line) => (
              <li key={line.id}>
                <svg width="40" height="20" aria-hidden="true">
                  <path d="M0 16.5h6M8 15l22 -12M34 16.5h6" />
                </svg>
                <span>{line.name}</span>
                <span>{line.gives}</span>
              </li>
            ))}
          </ul>
          <div className="sr-only">
            <Facts
              testId="settings-sources-text"
              rows={lines.map((line) => ({
                id: line.id,
                label: line.name,
                // Another screen reads it, so "never" would be a guess.
                value: line.answeredAt ? say(line, now) : line.state === 'unknown' ? 'last answer not known' : 'never answered',
              }))}
            />
          </div>
        </Panel>
      }
    />
  );
}
