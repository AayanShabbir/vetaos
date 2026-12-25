import {
  useCallback,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Btn } from '../../components/kit/kit';
import { SPOTLIGHT_ASKS } from '../../data/shell';
import { useStation } from '../useStation';
import { AvatarPlaceholder } from './AvatarPlaceholder';
import { describeVeta } from './chat';
import type { VetaState } from './client';
import { useStickToEnd } from './useStickToEnd';
import styles from './Veta.module.css';
import { VetaTurnView } from './VetaTurnView';

export interface VetaAvatarProps {
  state: VetaState;
  /** The same state in words. The avatar is hidden from screen readers; the line under it is not. */
  words: string;
  size: 'dock' | 'page';
}

export type RenderVetaAvatar = (props: VetaAvatarProps) => ReactNode;

const STATE_MARK: Record<VetaState, string> = {
  offline: '○',
  idle: '●',
  thinking: '▸',
  working: '▸',
  speaking: '▸',
  waiting: '◆',
  failed: '▲',
};

/** Avatar, state line, chat and input: the same four parts in the drawer and on the page. */
export function VetaPanel({
  size,
  shown = true,
  renderAvatar,
  header,
  inputRef,
}: {
  size: 'dock' | 'page';
  /** False while the panel is hidden: the avatar then leaves the page and draws nothing. */
  shown?: boolean;
  renderAvatar?: RenderVetaAvatar;
  header: ReactNode;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { activeDomain, veta, vetaScreen, openPlace, draft, setDraft } = useStation();
  const snapshot = useSyncExternalStore(veta.subscribe, veta.getSnapshot);
  const { client, turns } = snapshot;
  const { state, words } = describeVeta(snapshot);
  const active = turns.find((turn) => turn.status === 'running');
  const busy = active !== undefined;
  // Names one try of one answer, so the note below cannot come back for the next answer.
  const answer = active ? `${active.id}/${active.attempts}` : null;
  const [heldBy, setHeldBy] = useState<string | null>(null);
  const { ref: log, onScroll, away, toEnd } = useStickToEnd(turns);
  const id = size === 'dock' ? 'veta-ai' : 'veta-page';

  const send = (text: string) => {
    toEnd();
    veta.send(text, vetaScreen);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    setHeldBy(answer);
    if (busy) return;
    send(draft);
    setDraft('');
    // The Send button turns into Stop, and the focus must not go away with it.
    inputRef.current?.focus({ preventScroll: true });
  };

  const onStop = () => {
    veta.stop();
    inputRef.current?.focus({ preventScroll: true });
  };

  const onRetry = useCallback(
    (turnId: string) => {
      veta.retry(turnId, vetaScreen);
      inputRef.current?.focus({ preventScroll: true });
    },
    [inputRef, veta, vetaScreen],
  );
  const onConfirm = useCallback((turnId: string, confirmId: string) => void veta.confirm(turnId, confirmId), [veta]);

  return (
    <>
      <div className={styles.stage} data-size={size} data-talk={turns.length > 0 || undefined}>
        <div id={`${id}-living-sprite`} className={`veta-sprite ${styles.avatar}`} data-state={state} aria-hidden="true">
          {shown ? (renderAvatar?.({ state, words, size }) ?? <AvatarPlaceholder />) : null}
        </div>
        <header id={`${id}-header`} className={styles.head}>
          {header}
        </header>
      </div>

      <div className={styles.stateLine}>
        <p id={`${id}-state`} className={styles.state} role="status" data-state={state} title={words}>
          <span aria-hidden="true">{STATE_MARK[state]}</span> {words}
        </p>
        <span className={styles.feed} data-feed={client.feed} data-testid="veta-feed">
          {client.feed}
        </span>
      </div>

      <div
        ref={log}
        id={`${id}-messages`}
        className={styles.log}
        role="log"
        aria-label="Conversation with Veta"
        aria-live="polite"
        aria-busy={busy}
        tabIndex={0}
        onScroll={onScroll}
      >
        {turns.length ? (
          turns.map((turn) => (
            <VetaTurnView
              key={turn.id}
              turn={turn}
              busy={busy}
              onRetry={onRetry}
              onConfirm={onConfirm}
              onCancel={veta.cancel}
              onOpenPlace={openPlace}
            />
          ))
        ) : (
          <div className={styles.empty}>
            <p>No messages yet. The chat stays in memory until you reload.</p>
            {client.offline ? null : (
              <div id={`${id}-chips`} className={styles.asks} role="group" aria-label="Station prompts">
                {SPOTLIGHT_ASKS[activeDomain].map((ask) => (
                  <Btn key={ask} className={styles.askChip} onClick={() => send(ask)}>
                    {ask}
                  </Btn>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <form id={`${id}-form`} className={styles.form} autoComplete="off" onSubmit={onSubmit}>
        <div className={styles.line}>
          <div className={styles.field}>
            <input
              ref={inputRef}
              id={`${id}-input`}
              className={styles.input}
              type="text"
              placeholder="Ask about this station"
              aria-label="Message Veta"
              value={draft}
              onChange={(e) => setDraft(e.target.value, e.target.selectionStart ?? e.target.value.length)}
            />
            {busy ? (
              <Btn key="stop" id={`${id}-stop`} className={styles.send} variant="danger" onClick={onStop}>
                ■ Stop
              </Btn>
            ) : (
              <Btn key="send" id={`${id}-send`} className={styles.send} variant="chosen" type="submit">
                Send
              </Btn>
            )}
          </div>
          <Btn id={`${id}-talk`} aria-disabled="true" aria-describedby={`${id}-talk-reason`}>
            Hold to talk
          </Btn>
        </div>
        <div className={styles.line}>
          <span id={`${id}-talk-reason`} className={styles.label}>
            No voice yet
          </span>
          {away ? (
            <Btn className={styles.toEnd} onClick={toEnd}>
              Go to the end
            </Btn>
          ) : null}
        </div>
        {answer && heldBy === answer ? (
          <p className={styles.label} role="alert">
            Veta is still answering. Stop her or wait, your text stays here.
          </p>
        ) : null}
      </form>
    </>
  );
}
