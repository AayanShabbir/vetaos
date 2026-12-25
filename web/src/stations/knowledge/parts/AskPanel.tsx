import type { Ref } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Meta, SearchField } from '../../../components/kit/kit';
import { ageOf, daysBetween, plural, type Answer, type Note, type Vault } from '../vault';
import { NoteList, type NoteRow } from './NoteList';
import styles from './parts.module.css';

function age(note: Note, vault: Vault): string {
  const days = ageOf(note, vault.today);
  return days === null ? 'check date not known' : `checked ${days}d ago`;
}

function summary(answer: Answer, vault: Vault): string {
  const parts = [plural(answer.hits.length, 'note')];
  if (answer.topics.length > 1) parts.push(`in ${answer.topics.length} topics`);
  else if (answer.topics[0]) parts.push(`in ${answer.topics[0]}`);
  const line = [parts.join(' ')];
  if (answer.newest)
    line.push(
      `last check ${plural(Math.max(0, daysBetween(answer.newest, vault.today)), 'day')} ago`,
    );
  if (answer.stale) line.push(`${answer.stale} to check`);
  if (answer.undated) line.push(`${answer.undated} undated`);
  return line.join(' · ');
}

/** "What do I know about X": sentences as they stand in the notes, each with its source. */
export function AskPanel({
  vault,
  source,
  question,
  asked,
  answer,
  full,
  rows,
  chosen,
  open,
  ask,
  onType,
  inputRef,
}: {
  vault: Vault;
  source: Source;
  /** What is in the field. */
  question: string;
  /** What the answer is about: the field, or the open note when the field is empty. */
  asked: string | null;
  answer: Answer;
  /** Show the answer. Without it the panel is only the field. */
  full: boolean;
  /** Every note that matches, or all notes when nothing is asked. */
  rows: readonly NoteRow[];
  chosen: string | null;
  open: NamedAction;
  ask: NamedAction;
  onType: (text: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const typed = question.trim() !== '';
  return (
    <Panel
      title="What do I know about"
      source={source}
      className={full ? styles.tall : styles.short}
      data-testid="knowledge-search-panel"
    >
      <form
        className={styles.ask}
        onSubmit={(event) => {
          event.preventDefault();
          ask.run(question);
        }}
      >
        <SearchField
          ref={inputRef}
          label="Search knowledge"
          data-testid="knowledge-search-input"
          value={question}
          placeholder="type a word"
          onChange={(event) => onType(event.target.value)}
        />
        <Btn type="submit" data-testid="knowledge-search-button">
          Search
        </Btn>
      </form>
      {typed && !full ? (
        <Meta>
          {answer.hits.length
            ? `${summary(answer, vault)} · Enter reads them`
            : 'No note has these words'}
        </Meta>
      ) : null}
      {typed || (full && asked !== null) ? null : (
        <div className={styles.tries}>
          {vault.tries.map((word) => (
            <Btn key={word} variant="quiet" action={ask} arg={word}>
              {word}
            </Btn>
          ))}
        </div>
      )}
      {full && asked !== null ? (
        answer.hits.length ? (
          <section className={styles.answer} aria-label={`What the notes say about ${asked}`}>
            <h3 className={styles.asked}>{asked}</h3>
            <Meta>
              {typed ? '' : 'The open note and its links · '}
              {summary(answer, vault)}
            </Meta>
            <ol className={styles.quotes}>
              {answer.quotes.map(({ note, text }, index) => (
                <li key={note.id}>
                  <p>{text}</p>
                  <ActionButton
                    className={styles.cite}
                    action={open}
                    arg={`search:${note.id}`}
                    aria-label={`Source ${index + 1}: ${note.title}`}
                    onKeyDown={(event) => {
                      // The same keys as the rows below it.
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      event.preventDefault();
                      event.currentTarget.click();
                    }}
                  >
                    <span className={styles.citeMark}>{index + 1}</span>
                    <span className={styles.rowTitle}>{note.title}</span>
                    <span className={styles.rowMeta}>
                      {note.origin} · {age(note, vault)}
                    </span>
                  </ActionButton>
                </li>
              ))}
            </ol>
            <Meta>Quoted from the notes. No model wrote this.</Meta>
          </section>
        ) : (
          <p className={styles.copy} data-testid="knowledge-search-empty">
            {source.state === 'sample'
              ? 'No example results match this query.'
              : 'No note in this vault has all of these words.'}
          </p>
        )
      ) : null}
      {full && rows.length ? (
        <section
          className={styles.block}
          data-testid="knowledge-search-results"
          aria-label="Matching notes"
        >
          <h3 className={styles.blockHead}>
            {source.state === 'sample' ? 'Example results' : 'Matching notes'}
            <Meta>{rows.length.toLocaleString('en-US')}</Meta>
          </h3>
          <NoteList label="Matching notes" rows={rows} action={open} via="search" chosen={chosen} />
        </section>
      ) : null}
      {full && source.state === 'sample' ? (
        <p className={styles.copy} data-testid="knowledge-search-provenance">
          Example results are fixture content for layout only. Never accepted as live.
        </p>
      ) : null}
    </Panel>
  );
}
