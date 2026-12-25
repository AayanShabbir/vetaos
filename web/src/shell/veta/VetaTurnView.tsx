import { memo, useRef } from 'react';
import { Btn } from '../../components/kit/kit';
import type { VetaPrepared, VetaToolRun, VetaTurn } from './chat';
import { isPlace } from './place';
import styles from './Veta.module.css';

const TOOL: Record<VetaToolRun['status'], { mark: string; word: string }> = {
  running: { mark: '▸', word: 'running' },
  done: { mark: '●', word: 'done' },
  failed: { mark: '▲', word: 'failed' },
  unknown: { mark: '○', word: 'unknown if it finished' },
};

const PREPARED: Record<VetaPrepared['status'], { mark: string; word: string }> = {
  pending: { mark: '◆', word: 'Waits for you' },
  confirming: { mark: '▸', word: 'Confirming' },
  confirmed: { mark: '●', word: 'Confirmed by you' },
  cancelled: { mark: '○', word: 'Cancelled by you, nothing changed' },
  refused: { mark: '▲', word: 'Failed' },
  unknown: { mark: '▲', word: 'Unknown if it ran. Check before you ask again.' },
  withdrawn: { mark: '○', word: 'Not confirmed, the answer ended early' },
};

const TURN: Record<VetaTurn['status'], { mark: string; word: string }> = {
  running: { mark: '▸', word: 'Running' },
  done: { mark: '●', word: 'Answered' },
  stopped: { mark: '■', word: 'Stopped by you' },
  failed: { mark: '▲', word: 'Failed' },
  not_sent: { mark: '◆', word: 'Not sent' },
};

/**
 * What Veta wants to do, and what will change. Confirm and Cancel are on purpose not named actions
 * (src/actions): Veta can press those herself, and only the owner may press these.
 */
function PreparedCard({
  action,
  onConfirm,
  onCancel,
}: {
  action: VetaPrepared;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const { mark, word } = PREPARED[action.status];
  // The buttons leave with the decision, so the focus moves to the card that says what happened.
  const keepFocus = () => card.current?.focus({ preventScroll: true });
  return (
    <section
      ref={card}
      tabIndex={-1}
      className={styles.card}
      data-testid="veta-action"
      data-status={action.status}
      aria-label={`Prepared action: ${action.say}`}
    >
      <p className={styles.mark} data-status={action.status}>
        <span aria-hidden="true">{mark}</span> {word}
      </p>
      <p className={styles.say} dir="auto">
        {action.say}
      </p>
      {action.changes.length ? (
        <>
          <p className={styles.label}>What will change</p>
          <ul className={styles.changes}>
            {action.changes.map((change, index) => (
              <li key={index} dir="auto">
                {change}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {action.result ? <p>{action.result}</p> : null}
      {action.status === 'pending' ? (
        <>
          {action.blocked ? <p className={styles.label}>{action.blocked}</p> : null}
          <div className={styles.buttons}>
            <Btn
              variant="chosen"
              disabled={Boolean(action.blocked)}
              onClick={() => {
                keepFocus();
                onConfirm();
              }}
            >
              Confirm
            </Btn>
            <Btn
              onClick={() => {
                keepFocus();
                onCancel();
              }}
            >
              Cancel
            </Btn>
          </div>
        </>
      ) : null}
    </section>
  );
}

export interface VetaTurnViewProps {
  turn: VetaTurn;
  busy: boolean;
  onRetry: (turnId: string) => void;
  onConfirm: (turnId: string, confirmId: string) => void;
  onCancel: (turnId: string, confirmId: string) => void;
  onOpenPlace: (path: string) => void;
}

/** One message and its answer. Everything is plain text: nothing from Veta is read as markup. */
export const VetaTurnView = memo(function VetaTurnView({
  turn,
  busy,
  onRetry,
  onConfirm,
  onCancel,
  onOpenPlace,
}: VetaTurnViewProps) {
  const { mark, word } = TURN[turn.status];
  const canRetry = turn.status === 'not_sent' || (turn.status === 'failed' && !turn.retried);
  return (
    <article className={styles.turn} data-testid="veta-turn" data-status={turn.status}>
      <p className={styles.ask} dir="auto">
        <span className="sr-only">You: </span>
        {turn.ask}
      </p>
      {turn.tools.length ? (
        <ul className={styles.tools} aria-label="Tools Veta used">
          {turn.tools.map((tool, index) => (
            <li key={index} data-status={tool.status}>
              <span className={styles.mark} data-status={tool.status}>
                <span aria-hidden="true">{TOOL[tool.status].mark}</span> {tool.module}:
              </span>
              <span>
                {tool.tool}, {TOOL[tool.status].word}
                {tool.say ? `: ${tool.say}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {turn.text ? (
        <div className={styles.answer} dir="auto">
          {turn.text}
        </div>
      ) : null}
      {turn.sources.length ? (
        <div className={styles.sources}>
          <span className={styles.label}>Sources</span>
          {turn.sources.map((source) =>
            isPlace(source.path) ? (
              <a
                key={source.id}
                className={styles.source}
                data-testid="veta-source"
                href={source.path}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  onOpenPlace(source.path);
                }}
              >
                {source.label} <span aria-hidden="true">→</span>
              </a>
            ) : (
              <span key={source.id} className={styles.label} data-testid="veta-source">
                {source.label} (cannot be opened here)
              </span>
            ),
          )}
        </div>
      ) : null}
      {turn.actions.map((action) => (
        <PreparedCard
          key={action.confirmId}
          action={action}
          onConfirm={() => onConfirm(turn.id, action.confirmId)}
          onCancel={() => onCancel(turn.id, action.confirmId)}
        />
      ))}
      <footer className={styles.foot}>
        <span className={styles.mark} data-status={turn.status}>
          <span aria-hidden="true">{mark}</span> {word}
        </span>
        {turn.attempts > 1 ? <span className={styles.label}>tried {turn.attempts} times</span> : null}
        {canRetry ? (
          <Btn disabled={busy} title={busy ? 'Veta is answering' : undefined} onClick={() => onRetry(turn.id)}>
            Try again
          </Btn>
        ) : null}
        {turn.error ? <p className={styles.reason}>{turn.error.say}</p> : null}
      </footer>
    </article>
  );
});
