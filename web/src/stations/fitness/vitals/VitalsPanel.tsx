import { useCallback, useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Truth } from '../../../components/deck';
import {
  isBare,
  parseVitals,
  sourceNow,
  type Note,
  type Signal,
  type SignalId,
  type Source,
  type Vitals,
} from './contract';
import type { DayView } from './DayPlot';
import { Frame } from './Frame';
import { ChooseFile, ImportData, useHandOver } from './ImportData';
import { NoteMark, type Tone } from './marks';
import {
  DAYS_NEEDED,
  NAMES,
  WINDOW_DAYS,
  YEAR_DAYS,
  dayAndYear,
  dayFrom,
  dayNumber,
  slotX,
} from './model';
import { ReadinessLadder } from './ReadinessLadder';
import { SignalRows } from './SignalRows';
import { SignalView } from './SignalView';
import { SleepStrip } from './SleepStrip';
import { useSlidingStart } from './useSlidingStart';
import { WhatIsRead } from './WhatIsRead';
import { WorkoutGrid } from './WorkoutGrid';
import styles from './Vitals.module.css';

const UNREAD: Source = { state: 'unknown', asOf: null, reason: null };
const NOT_ADVICE = 'Your own numbers against your own usual. Not medical advice.';

export interface VitalsPanelProps {
  /** The importer's JSON as it came. Undefined or null means that nothing was brought in yet. */
  data?: unknown;
  /** Gets the chosen file and nothing else happens to it here. Without it no import control is shown. */
  onImport?: (file: File) => void;
  /** Earlier nights a part of the score needs. The importer has the same number. */
  nightsNeeded?: number;
  /** For tests. */
  now?: number;
}

function useNow(fixed?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return fixed ?? now;
}

export function VitalsPanel({ data, onImport, nightsNeeded = DAYS_NEEDED, now: fixed }: VitalsPanelProps) {
  const now = useNow(fixed);
  const none = data === undefined || data === null;
  const parsed = useMemo(() => (none ? null : parseVitals(data)), [none, data]);

  const hand = useHandOver(data, onImport);
  const frame = { ...hand.dropProps, 'data-over': hand.over ? '' : undefined };

  if (parsed?.ok && !isBare(parsed.vitals)) {
    return (
      <Bay
        vitals={parsed.vitals}
        source={sourceNow(parsed.vitals.source, now)}
        said={hand.said}
        onFiles={onImport && hand.take}
        nightsNeeded={nightsNeeded}
        frame={frame}
      />
    );
  }
  const reason = !parsed
    ? 'No health data on this Mac yet.'
    : parsed.ok
      ? (parsed.vitals.source.reason ?? 'The file was read, but it holds no readings.')
      : parsed.reason;
  return (
    <section className={styles.root} aria-label="Diagnostics" {...frame}>
      <Head source={UNREAD} facts={reason} />
      <div className={styles.bare}>
        <Frame title="No readings" aria-label="No readings" source={UNREAD} missing="Nothing was read yet">
          <ImportData over={hand.over} said={hand.said} onFiles={onImport && hand.take} />
        </Frame>
        <WhatIsRead nightsNeeded={nightsNeeded} />
      </div>
    </section>
  );
}

/** The signals a note is about, unless its sentence already names them. */
function NoteSignals({ note }: { note: Note }) {
  const names = note.signals.map((id) => NAMES[id]).filter((name) => !note.say.includes(name));
  return names.length ? <span className={styles.noteSignals}> ({names.join(', ')})</span> : null;
}

function Head({
  source,
  facts,
  said,
  children,
}: {
  source: Source;
  facts: string;
  /** Takes the place of the facts while there is something to say about a file. */
  said?: string;
  children?: ReactNode;
}) {
  return (
    <header className={styles.head}>
      <h2>Diagnostics</h2>
      {source === UNREAD ? null : <Truth source={{ state: source.state, asOf: source.asOf }} />}
      <div>
        {said ? null : <p>{facts}</p>}
        {said === undefined ? null : <p role="status">{said}</p>}
      </div>
      <div className={styles.headEnd}>
        <p>{NOT_ADVICE}</p>
        {children}
      </div>
    </header>
  );
}

const clockText = (instant: string) =>
  new Date(instant).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function Bay({
  vitals,
  source,
  said,
  onFiles,
  nightsNeeded,
  frame,
}: {
  vitals: Vitals;
  source: Source;
  said: string;
  onFiles?: (files: readonly File[]) => void;
  nightsNeeded: number;
  frame: object;
}) {
  const { signals, readiness, workouts, notes, problems, range } = vitals;
  const end = range.to;
  const watched = useMemo(
    () => new Set(notes.flatMap((n) => (n.level === 'watch' ? n.signals : []))),
    [notes],
  );
  // Amber only where a note asks the owner to look. Anything else outside the usual is a plain fact.
  const toneOf = useCallback(
    (s: Signal): Tone => (s.state === 'unknown' ? 'dim' : s.state !== 'usual' && watched.has(s.id) ? 'amber' : 'steel'),
    [watched],
  );

  const [picked, setPicked] = useState<SignalId | null>(null);
  const chosen = picked ?? signals.find((s) => toneOf(s) === 'amber')?.id ?? signals.find((s) => s.latest)?.id ?? 'resting_hr';
  const signal = signals.find((s) => s.id === chosen)!;
  const sleep = signals.find((s) => s.id === 'sleep_hours')!;

  const [picksDay, setDay] = useState<string | null>(null);
  const day = picksDay && picksDay <= end ? picksDay : null;
  const last = dayNumber(end);
  // The rows always show the newest days; the large view and the nights can go back.
  const dayIndex = day ? dayNumber(day) - last + WINDOW_DAYS - 1 : -1;
  const style = (dayIndex >= 0 ? { '--day-x': `${slotX(dayIndex, WINDOW_DAYS)}%` } : {}) as CSSProperties;

  const first = useMemo(() => {
    const oldest = signals.flatMap((s) => [s.series[0]?.day, s.latest?.day]).filter((d) => d !== undefined);
    return dayNumber([range.from, ...oldest].reduce((a, b) => (b < a ? b : a)));
  }, [signals, range.from]);
  const [long, setLong] = useState(false);
  const length = long ? Math.min(YEAR_DAYS, Math.max(WINDOW_DAYS, last - first + 1)) : WINDOW_DAYS;
  const home = last - length + 1;
  const [start, setStart] = useSlidingStart(day ? dayNumber(day) : null, home, length);
  const view: DayView = { first, last, start, length };
  const page = (step: -1 | 1) => {
    const next = Math.min(home, Math.max(first, start + step * length));
    const shown = dayNumber(day ?? signal.latest?.day ?? end);
    setStart(next);
    // The day keeps its place on the screen.
    setDay(dayFrom(Math.min(next + length - 1, Math.max(next, shown + next - start))));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !day) return;
    event.stopPropagation();
    setDay(null);
  };

  const facts = [
    source.reason,
    source.asOf ? `Last reading ${clockText(source.asOf)}.` : source.reason ? null : 'Time of the last reading not known.',
  ].filter(Boolean);

  return (
    <section
      className={styles.root}
      aria-label="Diagnostics"
      style={style}
      data-day={dayIndex >= 0 ? '' : undefined}
      onKeyDown={onKeyDown}
      {...frame}
    >
      <Head source={source} facts={facts.join(' ')} said={said}>
        {onFiles ? <ChooseFile label="Bring in a newer file" onFiles={onFiles} /> : null}
      </Head>
      <div className={styles.bays}>
        <ReadinessLadder
          readiness={readiness}
          signals={signals}
          nightsNeeded={nightsNeeded}
          source={source}
          chosen={chosen}
          onChoose={setPicked}
        />
        <SignalRows
          signals={signals}
          end={end}
          source={source}
          toneOf={toneOf}
          chosen={chosen}
          onChoose={setPicked}
        />
        <SignalView
          signal={signal}
          view={view}
          source={source}
          tone={toneOf(signal)}
          day={day}
          onDay={setDay}
          long={long}
          onLong={setLong}
          onPage={page}
        />
        <SleepStrip signal={sleep} view={view} source={source} day={day} onDay={setDay} />
        <WorkoutGrid workouts={workouts} range={range} source={source} day={day} onDay={setDay} />
        <Frame
          className={styles.notes}
          title="Notes"
          meta={`${problems.length ? `${problems.length} not read, ` : ''}file covers ${dayAndYear(range.from)} to ${dayAndYear(range.to)}`}
          aria-label="Notes"
          source={source}
        >
          <ul className={styles.noteList}>
            {notes.map((note, i) => (
              <li key={i}>
                <NoteMark level={note.level} />
                <span>
                  {note.say}
                  <NoteSignals note={note} />
                </span>
              </li>
            ))}
            {problems.map((problem, i) => (
              <li key={`p${i}`}>
                <NoteMark level="unread" />
                <span>{problem}</span>
              </li>
            ))}
            {!notes.length && !problems.length ? <li>No notes in this file.</li> : null}
          </ul>
        </Frame>
      </div>
    </section>
  );
}
