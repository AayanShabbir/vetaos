import type { FormEvent } from 'react';
import { SPOTLIGHT_ASKS, STATIONS } from '../data/shell';
import { useStation } from './useStation';
import styles from './AthenaDrawer.module.css';

export function AthenaDrawer() {
  const {
    activeDomain,
    athenaOpen,
    athenaMessages,
    closeAthena,
    sendAthenaMessage,
    draft,
    setDraft,
  } = useStation();

  const stationLabel = STATIONS.find((s) => s.id === activeDomain)?.label ?? 'Life';
  const chips = SPOTLIGHT_ASKS[activeDomain];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    sendAthenaMessage(draft);
    setDraft('');
  };

  return (
    <>
      <aside
        id="veta-ai-drawer"
        className={`veta-ai-drawer g-drawer g-window chamfer ch-xl ${athenaOpen ? 'is-open' : ''} ${styles.vetaAiDrawer}`}
        role="dialog"
        aria-label="Veta"
        data-shell-chrome=""
        data-hud={activeDomain === 'life' || activeDomain === 'engine' ? 'on' : undefined}
        data-planet={activeDomain === 'life' ? 'earth' : undefined}
        data-space={activeDomain === 'engine' ? 'engine' : 'apple'}
        data-open={String(athenaOpen)}
        aria-hidden={!athenaOpen}
        hidden={!athenaOpen}
      >
        <header className={`veta-ai-header g-drawer-head ${styles.vetaAiHeader}`}>
          <div id="veta-ai-living-sprite" className="veta-sprite is-idle" aria-hidden="true">
            <svg className="veta-sprite is-idle" viewBox="0 0 32 32" width="24" height="24" aria-hidden="true">
              <circle
                className="sprite-ring sprite-ring-outer"
                cx="16"
                cy="16"
                r="13"
                fill="none"
                stroke="var(--hv-accent)"
                strokeWidth="1.5"
              />
              <circle
                className="sprite-ring sprite-ring-fringe"
                cx="16"
                cy="16"
                r="8"
                fill="none"
                stroke="var(--hv-fringe-magenta)"
                strokeWidth="1"
              />
              <circle className="sprite-core" cx="16" cy="16" r="2.4" fill="var(--hv-text-primary)" />
            </svg>
          </div>
          <h2 className={`panel-title ${styles.vetaAiTitle}`}>Veta</h2>
          <span
            id="veta-ai-context-pill"
            className={`g-chip chamfer ch-sm veta-ai-context-pill ${styles.vetaAiContextPill}`}
          >
            {stationLabel}
          </span>
          <button
            id="veta-ai-close-btn"
            className={`g-btn g-btn-ghost chamfer ch-sm ${styles.vetaAiCloseBtn}`}
            type="button"
            data-ai-close="1"
            data-testid="athena-close"
            aria-label="Close Veta"
            onClick={closeAthena}
          >
            Close
          </button>
        </header>

        <div id="veta-ai-chips" className={`veta-ai-chips ${styles.vetaAiChips}`} role="group" aria-label="Station prompts">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              className={styles.vetaAiChip}
              onClick={() => sendAthenaMessage(chip)}
            >
              {chip}
            </button>
          ))}
        </div>

        <div id="veta-ai-messages" className={`veta-ai-messages ${styles.vetaAiMessages}`} role="log" aria-live="polite">
          {athenaMessages.map((msg) => (
            <div
              key={msg.id}
              className={`${styles.vetaAiMsg} ${msg.role === 'user' ? styles.vetaAiMsgUser : ''}`}
            >
              {msg.text}
            </div>
          ))}
        </div>

        <form id="veta-ai-form" className={`veta-ai-form g-chat ${styles.vetaAiForm}`} autoComplete="off" onSubmit={handleSubmit}>
          <input
            id="veta-ai-input"
            className={`g-input veta-ai-input chamfer ch-sm ${styles.vetaAiInput}`}
            type="text"
            placeholder="Ask about this station"
            aria-label="Message Veta"
            value={draft}
            onChange={(e) => setDraft(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          />
          <button
            id="veta-ai-send"
            className={`g-btn g-btn-primary chamfer ch-sm ${styles.vetaAiSend}`}
            type="submit"
          >
            Send
          </button>
        </form>
      </aside>

      <div
        id="veta-ai-popup"
        className={`veta-ai-action-popup v4-liquid-glass ${styles.vetaAiPopup}`}
        role="status"
        aria-live="polite"
        data-visible="false"
        hidden
      >
        <span className="v4-badge is-blue">AI Action</span>
        <span id="veta-ai-popup-summary" className="veta-ai-popup-summary" />
        <div className="veta-ai-popup-actions">
          <button id="veta-ai-undo-btn" className="obs-btn obs-btn-pill is-primary" type="button">
            Undo
          </button>
          <button
            id="veta-ai-popup-dismiss"
            className="obs-btn obs-btn-pill obs-btn-ghost"
            type="button"
            aria-label="Dismiss action notification"
          >
            ×
          </button>
        </div>
      </div>
    </>
  );
}
