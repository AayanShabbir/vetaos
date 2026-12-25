import { useEffect, useRef, useState } from 'react';
import { Btn, KeyValue, PageHeading, Panel, Segments, StateChip } from '../../components/kit/kit';
import { useOptics } from '../../hooks/useOptics';
import { MOVE, setCalmMotion, useAssemble, useCut, useMotionLevel, useMoves, type MotionLevel } from '../../motion';
import { ColdStart, readOwnerName, Room, saveOwnerName, type BootCheck, type BootOutcome } from '../../shell/boot';
import styles from './BootLab.module.css';

type Case = 'ok' | 'faults' | 'slow';
type Hour = '08' | '14' | '20' | '02';
type LabMode = 'full' | 'short' | 'auto';

/** Sample answers on their way. They may outlive a start, as late answers, but not the page. */
const waiting = new Set<number>();
const answerIn = (ms: number, state: 'ok' | 'off') => () =>
  new Promise<'ok' | 'off'>((resolve) => {
    const id = window.setTimeout(() => {
      waiting.delete(id);
      resolve(state);
    }, ms);
    waiting.add(id);
  });

/** Real reads of this page's own browser and server. The two other cases bend them on purpose and are marked SAMPLE. */
const REAL: readonly BootCheck[] = [
  { id: 'server', label: 'Web server', run: async () => ((await fetch('/', { cache: 'no-store' })).ok ? 'ok' : 'off') },
  { id: 'font', label: 'Geist Mono', run: async () => ((await document.fonts.load('400 13px "Geist Mono"')).length ? 'ok' : 'off') },
  { id: 'storage', label: 'Local settings', run: async () => (window.localStorage ? 'ok' : 'off') },
  { id: 'graphics', label: '3D graphics', run: async () => ('WebGL2RenderingContext' in window ? 'ok' : 'off') },
  { id: 'audio', label: 'Sound output', run: async () => ('AudioContext' in window ? 'ok' : 'off') },
  { id: 'network', label: 'Network', run: async () => (navigator.onLine ? 'ok' : 'off') },
];

const CASES: Record<Case, readonly BootCheck[]> = {
  ok: REAL,
  faults: REAL.map((check, i) => (i === 2 ? { ...check, run: answerIn(140, 'off') } : i === 4 ? { ...check, run: answerIn(900, 'off') } : check)),
  slow: REAL.map((check, i) => (i === 5 ? { ...check, run: answerIn(8000, 'ok') } : check)),
};

const MOMENTS = [
  { at: 200, name: 'Line of light' },
  { at: 520, name: 'Frames draw' },
  { at: 1200, name: 'Checks answer' },
  { at: 1950, name: 'Face' },
  { at: 2400, name: 'Greeting' },
] as const;
const LENGTH = 2600;

const FaceStandIn = () => <div className={styles.face}>face slot</div>;

export default function BootLab() {
  const { setReducedMotion } = useOptics();
  const level = useMotionLevel();
  const [checksCase, setCase] = useState<Case>('ok');
  const [mode, setMode] = useState<LabMode>('full');
  const [hour, setHour] = useState<Hour>('20');
  const [face, setFace] = useState(false);
  const [name, setName] = useState(() => readOwnerName() ?? '');
  const [run, setRun] = useState<{ id: number; holdAt?: number } | null>(null);
  const [last, setLast] = useState<(BootOutcome & { run: number }) | null>(null);
  const [assembly, setAssembly] = useState(0);
  const [value, setValue] = useState(38);
  const [broken, setBroken] = useState(false);
  const cut = useCut(broken, styles.value);
  const moves = useMoves();
  // Counted apart from `run`: the press that starts again can also be the one that ends the run before it.
  const runs = useRef(0);

  useEffect(
    () => () => {
      for (const id of waiting) window.clearTimeout(id);
      waiting.clear();
    },
    [],
  );

  const start = (holdAt?: number) => {
    runs.current += 1;
    setRun({ id: runs.current, holdAt });
  };
  const setLevel = (next: MotionLevel) => {
    setReducedMotion(next === 'still');
    setCalmMotion(next === 'calm');
  };
  const count = (state: string) => last?.checks.filter((check) => check.state === state).length ?? 0;
  const now = new Date(2026, 0, 15, Number(hour), 10);

  return (
    <main className={styles.page}>
      <PageHeading
        title="Cold start"
        facts="2.6 s in full, 0.6 s short, any key or click skips"
        sources={[{ id: 'motion', name: 'Motion level', tone: 'ok', state: level }]}
        actions={
          <Btn variant="chosen" onClick={() => start()} data-testid="boot-play">
            Play the cold start
          </Btn>
        }
      />

      <Panel
        className={styles.hero}
        title="Machine room"
        meta={last ? 'As the last start left it, one bay for each check' : 'Dark until a start has been played'}
        actions={<StateChip tone={last && checksCase === 'ok' ? 'ok' : 'idle'}>{!last ? 'UNKNOWN' : checksCase === 'ok' ? 'LIVE' : 'SAMPLE'}</StateChip>}
      >
        <div className={styles.room}>
          <Room bays={last?.checks.map((check) => check.state) ?? REAL.map(() => 'dark')} width={1400} height={420} a={210} b={90} />
        </div>
      </Panel>

      <Panel title="Timeline" meta="Press a moment to stand still there" actions={<StateChip>SAMPLE</StateChip>}>
        <div className={styles.track}>
          {MOMENTS.map((moment) => (
            <button
              key={moment.at}
              type="button"
              className={styles.moment}
              style={{ left: `${(moment.at / LENGTH) * 100}%` }}
              onClick={() => start(moment.at)}
              data-testid={`boot-hold-${moment.at}`}
            >
              <span>{(moment.at / 1000).toFixed(2)} s</span>
              <span>{moment.name}</span>
            </button>
          ))}
        </div>
      </Panel>

      <div className={styles.columns}>
        <Panel title="Start" actions={<StateChip tone={checksCase === 'ok' ? 'ok' : 'idle'}>{checksCase === 'ok' ? 'LIVE' : 'SAMPLE'}</StateChip>}>
          <Segments
            label="Checks"
            ariaLabel="Checks"
            value={checksCase}
            onSelect={(next) => {
              setCase(next);
              setLast(null);
            }}
            options={[
              { value: 'ok', label: 'Real', testId: 'case-ok' },
              { value: 'faults', label: 'Two faults', testId: 'case-faults' },
              { value: 'slow', label: 'One slow', testId: 'case-slow' },
            ]}
          />
          <Segments
            label="Mode"
            ariaLabel="Mode"
            value={mode}
            onSelect={setMode}
            options={[
              { value: 'full', label: 'Full', testId: 'mode-full' },
              { value: 'short', label: 'Short', testId: 'mode-short' },
              { value: 'auto', label: 'Once a day', testId: 'mode-auto' },
            ]}
          />
          <Segments
            label="Time"
            ariaLabel="Local time"
            value={hour}
            onSelect={setHour}
            options={(['08', '14', '20', '02'] as const).map((value) => ({ value, label: `${value}:10`, testId: `hour-${value}` }))}
          />
          <Segments
            label="Motion"
            ariaLabel="Motion level"
            value={level}
            onSelect={setLevel}
            options={[
              { value: 'full', label: 'Full', testId: 'level-full' },
              { value: 'calm', label: 'Calm', testId: 'level-calm' },
              { value: 'still', label: 'Still', testId: 'level-still' },
            ]}
          />
          <Segments
            label="Face"
            ariaLabel="Face slot"
            value={face ? 'on' : 'off'}
            onSelect={(next) => setFace(next === 'on')}
            options={[
              { value: 'off', label: 'Empty', testId: 'face-off' },
              { value: 'on', label: 'Stand-in', testId: 'face-on' },
            ]}
          />
          <label className={styles.name}>
            <span>Name</span>
            <input
              value={name}
              placeholder="operator"
              maxLength={40}
              onChange={(event) => {
                setName(event.target.value);
                saveOwnerName(event.target.value);
              }}
            />
          </label>
        </Panel>

        <Panel
          title="Last start"
          actions={<StateChip tone={last && checksCase === 'ok' ? 'ok' : 'idle'}>{!last ? 'UNKNOWN' : checksCase === 'ok' ? 'LIVE' : 'SAMPLE'}</StateChip>}
        >
          {last ? (
            <KeyValue
              rows={[
                ['Ended by', last.skipped ? 'key or click' : 'its own time'],
                ['Answered ok', count('ok')],
                ['Faults', count('off')],
                ['Still checking', count('pending')],
              ]}
            />
          ) : (
            <span>No start has been played on this page yet.</span>
          )}
        </Panel>

        <Panel title="Moves" actions={<StateChip>SAMPLE</StateChip>}>
          <Assembly key={assembly} run={assembly} />
          <div className={styles.buttons}>
            <Btn onClick={() => setAssembly((n) => n + 1)} data-testid="assemble">
              Assemble {MOVE.assemble} ms
            </Btn>
            <Btn onClick={() => setValue((v) => (v > 50 ? 24 : 86))}>Settle {MOVE.settle} ms</Btn>
            <Btn onClick={() => setBroken((b) => !b)} data-testid="break">
              {broken ? 'Repair the value' : `Break the value, cut ${MOVE.cut} ms`}
            </Btn>
          </div>
          <div className={styles.gauge}>
            <span className={moves.settle} style={{ transform: `scaleX(${value / 100})` }} />
          </div>
          <div {...cut}>
            {broken ? <StateChip tone="fail">link lost</StateChip> : <StateChip tone="ok">{value}% used</StateChip>}
          </div>
        </Panel>
      </div>

      {run ? (
        <ColdStart
          key={run.id}
          checks={CASES[checksCase]}
          name={name}
          now={now}
          mode={mode}
          holdAt={run.holdAt}
          renderFace={face ? FaceStandIn : undefined}
          onDone={(outcome) => {
            setLast({ ...outcome, run: run.id });
            setRun(null);
          }}
          onLate={(late) =>
            setLast((shown) =>
              shown?.run === run.id
                ? { ...shown, checks: shown.checks.map((check) => (check.id === late.id ? late : check)) }
                : shown,
            )
          }
        />
      ) : null}
    </main>
  );
}

/** Four small panels. A new `run` stands for a new screen, so that the once-a-session move can be seen again. */
function Assembly({ run }: { run: number }) {
  const panel = useAssemble(`lab-boot-${run}`);
  return (
    <div className={styles.assembly}>
      {['One', 'Two', 'Three', 'Four'].map((label, i) => (
        <div key={label} {...panel(i, styles.tile)}>
          {label}
        </div>
      ))}
    </div>
  );
}
