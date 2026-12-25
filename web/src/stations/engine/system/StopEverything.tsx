import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel } from '../../../components/deck';
import { ageText } from '../../../components/deck/format';
import { useNow } from '../../../components/deck/hooks';
import { Btn, Meta, StateChip, type Tone } from '../../../components/kit/kit';
import type { RequestState } from '../../../requests/requestContract';
import { MAX_AGE_MS, useAwake, useStopEverything, withRuns, type StopList } from './useStopEverything';
import styles from './StopEverything.module.css';

export const HOLD_MS = 1200;
const HOLD_ID = 'system-stop-everything';

const STATE: Record<RequestState, { tone: Tone; word: string }> = {
  draft: { tone: 'idle', word: 'draft' },
  active: { tone: 'ok', word: 'running' },
  checking: { tone: 'ok', word: 'checking' },
  needs_owner: { tone: 'wait', word: 'needs you' },
  done: { tone: 'idle', word: 'ended, a run is left' },
  stopped: { tone: 'idle', word: 'stopped, a run is left' },
};

const many = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "3 requests, 2 of them with runs", or "3 now, 2 of ...". With pages left unread both numbers are only the least. */
function stopText({ rows, more }: Pick<StopList, 'rows' | 'more'>, count = many(rows.length, 'request')): string {
  const least = more ? 'at least ' : '';
  return `${least}${count}, ${least}${withRuns(rows)} of them with runs`;
}

/** Hold with the mouse, a finger, Space or Enter. Letting go early does nothing. */
function useHold(ready: boolean, onHeld: () => void) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  }, []);
  // The engine can go away in the middle of a hold, and so can the tab. That ends the hold, not only its look.
  useEffect(() => (ready ? stop : undefined), [ready, stop]);
  const start = () => {
    if (!ready || timer.current !== undefined) return;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      stop();
      onHeld();
    }, HOLD_MS);
  };
  const isPress = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter';
  return {
    holding: holding && ready,
    hold: {
      onPointerDown: (event: { button: number }) => {
        if (event.button === 0) start();
      },
      onPointerUp: stop,
      onPointerLeave: stop,
      onPointerCancel: stop,
      onBlur: stop,
      onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
      onKeyDown: (event: KeyboardEvent) => {
        if (!isPress(event)) return stop();
        event.preventDefault();
        if (!event.repeat) start();
      },
      onKeyUp: (event: KeyboardEvent) => {
        if (isPress(event)) stop();
      },
    },
  };
}

/** Why nobody can say yes to this list any more, or null. The owner can think for minutes; the engine goes on. */
function outdated(list: StopList, changed: boolean): string | null {
  if (changed) return 'The requests changed since this list.';
  return Date.now() - Date.parse(list.asOf) < MAX_AGE_MS ? null : 'This list is too old.';
}

function StopConfirm({
  list,
  changed,
  step,
  confirm,
  cancel,
  renew,
}: {
  list: StopList;
  changed: boolean;
  step: 'listing' | 'confirm' | 'sending';
  confirm: NamedAction;
  cancel: NamedAction;
  renew: NamedAction;
}) {
  const sending = step === 'sending';
  // Draws the age every second, and with it the moment at which the list gets too old.
  const age = ageText(list.asOf, useNow()) ?? 'an unknown time';
  const old = step === 'confirm' ? outdated(list, changed) : null;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);

  // The safe answer has the focus, so a key that is still down cannot stop anything. A list that changes, or a
  // new one, asks again from there; a read that only confirms the list leaves the focus alone.
  useEffect(() => box.current?.querySelector<HTMLElement>('[data-safe]')?.focus(), [changed, step]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!sending) cancel.run('');
        return;
      }
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
      if (event.key !== 'Tab') return;
      const stops = [...(box.current?.querySelectorAll<HTMLElement>('[tabindex="0"], button') ?? [])];
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const next = stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length];
      event.preventDefault();
      next?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [cancel, sending]);

  // However it closes, the keys go back to the button that opened it.
  useEffect(() => () => document.getElementById(HOLD_ID)?.focus(), []);

  return createPortal(
    <div className={styles.veil}>
      <div
        ref={box}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-facts`}
        className={styles.confirm}
        data-testid="system-stop-confirm"
      >
        <h2 id={`${id}-title`} className={styles.title}>
          <span aria-hidden="true" />
          Stop everything
        </h2>
        <p id={`${id}-facts`} className={styles.facts}>
          This stops every started request in this workspace, including any that start before the engine acts.{' '}
          {list.rows.length
            ? `The list has ${stopText(list)}.`
            : list.more
              ? 'The newest requests are all finished. Older ones were not read, and this stops those too.'
              : 'The engine lists nothing unfinished.'}
        </p>
        {list.rows.length ? (
          <ul className={styles.list} aria-label="What would stop now" tabIndex={0}>
            {list.rows.map((row) => (
              <li key={row.request_id} data-request={row.request_id}>
                <span className={styles.goal}>{row.goal}</span>
                <StateChip tone={STATE[row.state].tone}>{STATE[row.state].word}</StateChip>
                <Meta className={styles.who}>
                  {`${row.lead_harness} · ${row.repo} · ${row.run_states.length ? `runs: ${row.run_states.join(', ')}` : 'no run now'}`}
                </Meta>
              </li>
            ))}
          </ul>
        ) : null}
        <div className={styles.age}>
          {old ? <StateChip role="status" tone="wait">{`${old} Read ${age} ago.`}</StateChip> : <Meta>{`List read ${age} ago.`}</Meta>}
          {old ? <Btn action={renew}>Show the new list</Btn> : null}
        </div>
        <Meta>
          A stopped request does not go on later. New requests can still start: only veta-stop, on the machine of the
          runner, blocks those too.
        </Meta>
        <div className={styles.answers}>
          <Btn data-safe="" action={cancel}>
            Keep running
          </Btn>
          <Btn variant="danger" className={styles.yes} action={confirm} data-testid="system-stop-yes">
            {sending ? 'Stopping' : step === 'listing' ? 'Reading the list' : 'Stop all requests'}
          </Btn>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** One guarded stop: hold for 1.2 seconds, read what will stop, then say yes. */
export function StopEverything() {
  const { source, blocked, linked, ahead, list, changed, step, note, prepare, cancel, confirm, setNote, read } =
    useStopEverything();
  const awake = useAwake();
  const reason = blocked ?? (step === 'listing' ? 'Reading what would stop.' : null);
  const { holding, hold } = useHold(awake && reason === null && step === 'idle', () => void prepare());

  const named = useMemo(() => {
    const show: NamedAction = {
      name: 'system.stopEverything',
      label: () => 'Go to Stop everything. Only the owner can hold it.',
      blocked: () => reason,
      // By name it only comes under the owner's finger: the hold is the guard, and it stays by hand.
      run: () => {
        document.getElementById(HOLD_ID)?.focus();
        setNote('Hold the button for 1.2 seconds, by hand.');
      },
    };
    const yes: NamedAction = {
      name: 'system.stopConfirm',
      label: () => 'Stop every started request in this workspace',
      // Asked again at the press itself, so a list that got old since the last picture is refused too.
      blocked: () =>
        step === 'sending'
          ? 'The stop is on its way.'
          : !list
            ? 'Hold Stop everything first.'
            : step === 'confirm'
              ? outdated(list, changed)
              : 'Reading what would stop.',
      run: () => void confirm(),
    };
    const no: NamedAction = {
      name: 'system.stopCancel',
      label: () => 'Close the list and stop nothing',
      blocked: () => (list && step !== 'sending' ? null : 'There is no list open.'),
      run: cancel,
    };
    const renew: NamedAction = {
      name: 'system.stopRenew',
      label: () => 'Read again what would stop',
      blocked: () => (list && step === 'confirm' ? null : 'There is no list open.'),
      run: () => void prepare(),
    };
    const again: NamedAction = {
      name: 'system.readEngine',
      label: () => 'Read the engine again',
      blocked: () => (linked ? null : 'This window has no link to an engine.'),
      run: () => void read(),
    };
    return { show, yes, no, renew, again };
  }, [reason, step, list, changed, linked, prepare, confirm, cancel, setNote, read]);
  useEffect(() => registerActions(Object.values(named)), [named]);

  const hintId = useId();
  return (
    <>
      <Panel id="system-stop" title="Stop everything" source={source}>
        <div className={styles.stop}>
          <Btn
            id={HOLD_ID}
            data-testid={HOLD_ID}
            data-action={named.show.name}
            className={styles.hold}
            data-holding={holding || undefined}
            variant={reason ? 'outline' : 'danger'}
            aria-disabled={reason ? true : undefined}
            aria-describedby={hintId}
            title={reason ?? undefined}
            {...hold}
          >
            <span className={styles.mark} aria-hidden="true" />
            <span className={styles.label}>{holding ? 'Keep holding' : 'Stop everything'}</span>
            <span className={styles.how}>{reason ? 'off' : 'hold 1.2 s'}</span>
          </Btn>
          <p id={hintId} className={styles.hint}>
            {reason
              ? `${linked ? '' : 'It works in the desktop app. '}Without an engine, run veta-stop on the machine of the runner.`
              : `${ahead?.rows.length ? `Stops all requests: ${stopText(ahead, `${ahead.rows.length} now`)}.` : ahead?.more ? 'Nothing unfinished among the newest requests.' : 'Nothing is unfinished now.'} You see the list before anything stops.`}
          </p>
          {linked && blocked ? (
            <Btn className={styles.again} action={named.again}>
              Read again
            </Btn>
          ) : null}
          <p role="status" className={styles.note}>
            {note}
          </p>
        </div>
      </Panel>
      {list && step !== 'idle' ? (
        <StopConfirm list={list} changed={changed} step={step} confirm={named.yes} cancel={named.no} renew={named.renew} />
      ) : null}
    </>
  );
}
