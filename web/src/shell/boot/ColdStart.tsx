import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { StateChip } from '../../components/kit/kit';
import { useMotionLevel } from '../../motion';
import { BOOT_TIMES, greet, markFullBoot, planBoot, readOwnerName, type BootMode } from './bootPlan';
import styles from './ColdStart.module.css';
import { focusPageHeading } from './focusHeading';
import { QuietLine } from './QuietLine';

export interface BootCheck {
  id: string;
  label: string;
  run: () => Promise<'ok' | 'off'>;
}

export interface BootResult {
  id: string;
  label: string;
  /** `pending` had not answered when the start ended: show it as "still checking". `onLate` brings the answer. */
  state: 'ok' | 'off' | 'pending';
  /** Measured time to the answer, or null while there is none. */
  ms: number | null;
}

export interface BootOutcome {
  /** True when a key or a click ended it, so sound may start now. */
  skipped: boolean;
  checks: readonly BootResult[];
}

export interface ColdStartProps {
  checks: readonly BootCheck[];
  /** Left out: read from local settings. Empty or not set: "operator". */
  name?: string | null;
  now?: Date;
  onDone?: (outcome: BootOutcome) => void;
  /** Called for each check that answers after `onDone`, also when the cold start is no longer on the page. */
  onLate?: (result: BootResult) => void;
  /** auto: full once a day, short after that. */
  mode?: BootMode;
  renderFace?: () => ReactNode;
  /** Lab only: stand still at this millisecond until a key or a click. */
  holdAt?: number;
}

/** Once every check has answered, the words stay this long so that they can be read. */
const READ_MS = 400;

/**
 * The start of the app: the name, then each check as a log line with its real answer. It covers the app while the
 * app loads. It ends soon after the last answer, and never later than its plan says.
 */
export function ColdStart({ checks, name, now, onDone, onLate, mode = 'auto', renderFace, holdAt }: ColdStartProps) {
  const level = useMotionLevel();
  // Everything about this start is decided once, at its first frame.
  const [start] = useState(() => {
    const at = now ?? new Date();
    return { at, checks, calm: level === 'calm', plan: planBoot(mode, level, at), name: (name === undefined ? readOwnerName() : name)?.trim() || 'operator' };
  });
  const [results, setResults] = useState<readonly BootResult[]>(() =>
    start.checks.map(({ id, label }) => ({ id, label, state: 'pending', ms: null })),
  );
  const [clock, setClock] = useState(holdAt ?? 0);
  const [done, setDone] = useState(false);
  // The lab's held picture shows its own moment, whatever has answered.
  const settled = holdAt === undefined && results.every((row) => row.state !== 'pending');
  const asked = useRef(false);
  const ended = useRef(false);
  const late = useRef(onLate);

  const { plan } = start;
  const times = BOOT_TIMES[plan];
  const quiet = plan === 'line';

  const finish = useEffectEvent((skipped: boolean) => {
    if (ended.current) return;
    ended.current = true;
    setDone(true);
    onDone?.({ skipped, checks: results });
    // The quiet line never covered the app, so focus was placed when it appeared.
    if (!quiet) focusPageHeading();
  });

  useEffect(() => {
    late.current = onLate;
  }, [onLate]);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    if (plan === 'full' && mode === 'auto') markFullBoot(start.at);
    if (plan === 'line') focusPageHeading();
    for (const [index, check] of start.checks.entries()) {
      const sent = performance.now();
      const answer = (state: 'ok' | 'off') => {
        const ms = performance.now() - sent;
        if (ended.current) late.current?.({ id: check.id, label: check.label, state, ms });
        else setResults((all) => all.map((row, i) => (i === index ? { ...row, state, ms } : row)));
      };
      // The extra step turns an error thrown before the promise into a fault too.
      Promise.resolve()
        .then(check.run)
        .then(
          (state) => (state === 'ok' ? 'ok' : 'off'),
          () => 'off' as const,
        )
        .then(answer);
    }
  }, [start, plan, mode]);

  useEffect(() => {
    if (holdAt !== undefined) return;
    const marks = [times.checks, times.greet].map((ms) => window.setTimeout(() => setClock(ms), ms));
    marks.push(window.setTimeout(() => finish(false), times.end));
    return () => marks.forEach((id) => window.clearTimeout(id));
  }, [times, holdAt]);

  useEffect(() => {
    if (!settled || quiet) return;
    const id = window.setTimeout(() => finish(false), READ_MS);
    return () => window.clearTimeout(id);
  }, [settled, quiet]);

  useEffect(() => {
    if (done) return;
    const onKey = (event: KeyboardEvent) => {
      // The covered app must not act on this key. Browser shortcuts still work.
      if (!quiet) {
        event.stopPropagation();
        if (!event.metaKey && !event.ctrlKey && !event.altKey) event.preventDefault();
      }
      if (!event.repeat) finish(true);
    };
    const onClick = (event: MouseEvent) => {
      // Over the usable app the quiet line only steps aside; the click goes where it was meant to go.
      if (!quiet) event.stopPropagation();
      finish(true);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('click', onClick, true);
    };
  }, [done, quiet]);

  if (done) return null;

  const speaking = clock >= times.greet || settled;
  const words = greet(results.map((row) => row.state), start.name, start.at);
  const faulty = results.some((row) => row.state === 'off');
  const greeting = speaking ? (
    <>
      {words.state ? (
        <span className={styles.state} data-fault={faulty || undefined}>
          {faulty ? <span aria-hidden="true">▲ </span> : null}
          {words.state}
        </span>
      ) : null}
      {words.state && words.hello ? ' ' : null}
      {words.hello ? <span className={styles.hello}>{words.hello}</span> : null}
    </>
  ) : null;

  if (quiet) return <QuietLine>{greeting}</QuietLine>;

  const face = renderFace?.();
  const answering = settled || clock >= times.checks;

  return (
    <section
      className={styles.boot}
      aria-label="Starting"
      data-testid="cold-start"
      data-plan={plan}
      data-calm={start.calm || undefined}
      data-held={holdAt === undefined ? undefined : ''}
    >
      <div className={styles.console}>
        <p className={styles.name}>VetaOS</p>
        <div className={styles.upper}>
          {face ? <div className={styles.face}>{face}</div> : null}
          <p className={styles.greeting} role="status">
            {greeting}
          </p>
        </div>
        <ol className={styles.checks}>
          {results.map((row, i) => (
            <li key={row.id} className={styles.check}>
              <span className={styles.index} aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <span className={styles.label}>{row.label}</span>
              {answering && row.ms !== null ? (
                <span className={styles.answer}>
                  <span className={styles.ms}>{row.ms < 1 ? '<1' : Math.round(row.ms)} ms</span>
                  <StateChip tone={row.state === 'ok' ? 'ok' : 'fail'}>{row.state}</StateChip>
                </span>
              ) : null}
              {row.state === 'pending' && clock >= times.greet ? (
                <span className={`${styles.answer} ${styles.open}`}>
                  <span aria-hidden="true">►</span> still checking
                </span>
              ) : null}
            </li>
          ))}
        </ol>
        {plan === 'full' ? <p className={styles.hint}>Any key skips</p> : null}
      </div>
    </section>
  );
}
