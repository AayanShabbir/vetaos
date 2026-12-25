import { useCallback, useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Panel } from '../../../components/kit/kit';
import {
  isBare,
  parseVitals,
  sourceNow,
  type Signal,
  type SignalId,
  type Source,
  type SourceState,
  type Vitals,
} from './contract';
import { ChooseFile, ImportData } from './ImportData';
import { NoteMark, SourceTag, type Tone } from './marks';
import { NAMES, dayAndYear, slotX, windowIndex } from './model';
import { ReadinessLadder } from './ReadinessLadder';
import { SignalRows } from './SignalRows';
import { SignalView } from './SignalView';
import { SleepStrip } from './SleepStrip';
import { WorkoutGrid } from './WorkoutGrid';
import styles from './Vitals.module.css';

/** Nights with sleep, in the last 28 days, before a score makes sense. The importer must use the same number. */
export const NIGHTS_NEEDED = 14;

const NOT_ADVICE = 'Your own numbers against your own usual. Not medical advice.';

export interface VitalsPanelProps {
  /** The importer's JSON as it came. Undefined or null means that nothing was brought in yet. */
  data?: unknown;
  /** Gets the chosen file and nothing else happens to it here. Without it no import control is shown. */
  onImport?: (file: File) => void;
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

export function VitalsPanel({ data, onImport, nightsNeeded = NIGHTS_NEEDED, now: fixed }: VitalsPanelProps) {
  const now = useNow(fixed);
  const none = data === undefined || data === null;
  const parsed = useMemo(() => (none ? null : parseVitals(data)), [none, data]);

  if (parsed?.ok && !isBare(parsed.vitals)) {
    return (
      <Bay
        vitals={parsed.vitals}
        source={sourceNow(parsed.vitals.source, now)}
        onImport={onImport}
        nightsNeeded={nightsNeeded}
      />
    );
  }
  const reason = !parsed
    ? 'No health data on this Mac yet.'
    : parsed.ok
      ? (parsed.vitals.source.reason ?? 'The file was read, but it holds no readings.')
      : parsed.reason;
  return (
    <section className={styles.root} aria-label="Diagnostics">
      <Head state="unknown" facts={reason} />
      <Panel className={styles.nothing} title="No readings" aria-label="No readings" actions={<SourceTag state="unknown" />}>
        <ImportData onImport={onImport} />
      </Panel>
    </section>
  );
}

function Head({ state, facts, children }: { state: SourceState; facts: string; children?: ReactNode }) {
  return (
    <header className={styles.head}>
      <h2>Diagnostics</h2>
      <SourceTag state={state} />
      <p>{facts}</p>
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
  onImport,
  nightsNeeded,
}: {
  vitals: Vitals;
  source: Source;
  onImport?: (file: File) => void;
  nightsNeeded: number;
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
  const dayIndex = day ? windowIndex(day, end) : -1;
  const style = (dayIndex >= 0 ? { '--day-x': `${slotX(dayIndex)}%` } : {}) as CSSProperties;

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
    >
      <Head state={source.state} facts={facts.join(' ')}>
        {onImport ? <ChooseFile label="Bring in a newer file" onFiles={(files) => files[0] && onImport(files[0])} /> : null}
      </Head>
      <div className={styles.bays}>
        <ReadinessLadder
          readiness={readiness}
          sleep={sleep}
          to={end}
          nightsNeeded={nightsNeeded}
          source={source.state}
          chosen={chosen}
          onChoose={setPicked}
        />
        <SignalRows
          signals={signals}
          end={end}
          source={source.state}
          toneOf={toneOf}
          chosen={chosen}
          onChoose={setPicked}
        />
        <SignalView signal={signal} end={end} source={source.state} tone={toneOf(signal)} day={day} onDay={setDay} />
        <SleepStrip signal={sleep} end={end} source={source.state} day={day} onDay={setDay} />
        <WorkoutGrid workouts={workouts} range={range} source={source.state} day={day} onDay={setDay} />
        <Panel
          className={styles.notes}
          title="Notes"
          meta={`${problems.length ? `${problems.length} not read, ` : ''}file covers ${dayAndYear(range.from)} to ${dayAndYear(range.to)}`}
          aria-label="Notes"
          actions={<SourceTag state={source.state} />}
        >
          <ul className={styles.noteList}>
            {notes.map((note, i) => (
              <li key={i}>
                <NoteMark level={note.level} />
                <span>
                  {note.say}
                  {note.signals.length ? (
                    <span className={styles.noteSignals}> ({note.signals.map((id) => NAMES[id]).join(', ')})</span>
                  ) : null}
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
        </Panel>
      </div>
    </section>
  );
}
