import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SPOTLIGHT_ASKS } from '../data/shell';
import { useStation } from './useStation';
import styles from './Spotlight.module.css';

export function Spotlight() {
  const { activeDomain, spotlightOpen, closeSpotlight, openAthena } = useStation();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (spotlightOpen) {
      inputRef.current?.focus();
    }
  }, [spotlightOpen]);

  const asks = SPOTLIGHT_ASKS[activeDomain];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setQuery('');
    closeSpotlight();
    openAthena(trimmed);
  };

  const handleAsk = (ask: string) => {
    setQuery('');
    closeSpotlight();
    openAthena(ask);
  };

  return (
    <div
      id="veta-spotlight"
      className={`veta-spotlight ${styles.vetaSpotlight}`}
      data-shell-chrome=""
      data-hud="on"
      role="dialog"
      aria-label="Ask Veta"
      hidden={!spotlightOpen}
    >
      <form
        id="veta-spotlight-form"
        className={`veta-spotlight-field ${styles.vetaSpotlightField}`}
        onSubmit={handleSubmit}
      >
        <span className={`veta-spotlight-icon ${styles.vetaSpotlightIcon}`} aria-hidden="true">
          &gt;
        </span>
        <input
          ref={inputRef}
          id="veta-spotlight-input"
          className={`veta-spotlight-input ${styles.vetaSpotlightInput}`}
          type="text"
          placeholder="Ask Veta"
          aria-label="Ask Veta"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>
      <ul
        id="veta-spotlight-results"
        className={`veta-spotlight-results ${styles.vetaSpotlightResults}`}
        role="listbox"
        aria-label="Suggested asks"
      >
        {asks.map((ask) => (
          <li key={ask} role="option" aria-selected="false">
            <button
              type="button"
              className={`veta-spotlight-ask ${styles.vetaSpotlightAsk}`}
              onClick={() => handleAsk(ask)}
            >
              {ask}
            </button>
          </li>
        ))}
      </ul>
      <p id="veta-spotlight-empty" className={`veta-spotlight-note ${styles.vetaSpotlightNote}`} hidden>
        Type a question, then press Return.
      </p>
      <p
        id="veta-spotlight-error"
        className={`veta-spotlight-note is-error ${styles.vetaSpotlightNote} ${styles.vetaSpotlightNoteError}`}
        hidden
      >
        Veta did not open. Press Escape and try again.
      </p>
    </div>
  );
}
