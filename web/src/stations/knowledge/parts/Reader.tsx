import type { ReactNode } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Meta, StateChip } from '../../../components/kit/kit';
import { ageOf, plural, suggestLink, type Note, type VaultIndex } from '../vault';
import { Mark, markOf } from './Mark';
import { NoteList } from './NoteList';
import styles from './parts.module.css';

const KIND: Record<Note['kind'], string> = {
  note: 'Note',
  project: 'Topic page',
  decision: 'Decision',
};

export interface ReaderActions {
  open: NamedAction;
  close: NamedAction;
  show: NamedAction;
  check: NamedAction;
  link: NamedAction;
}

export function rowsOf(index: VaultIndex, ids: Iterable<string>, limit: number) {
  return [...ids]
    .flatMap((id) => index.byId.get(id) ?? [])
    .sort(
      (a, b) =>
        index.near.get(b.id)!.size - index.near.get(a.id)!.size || a.title.localeCompare(b.title),
    )
    .map((note) => {
      const age = ageOf(note, index.vault.today);
      const links = index.near.get(note.id)!.size;
      return {
        id: note.id,
        title: note.title,
        mark: <Mark {...markOf(note, links, age, limit)} />,
        meta: plural(links, 'link'),
      };
    });
}

/** The open note: its text, how far it can be trusted, and where it leads. */
export function Reader({
  index,
  source,
  note,
  limit,
  actions,
  message,
}: {
  index: VaultIndex;
  source: Source;
  note: Note;
  limit: number;
  actions: ReaderActions;
  message: ReactNode;
}) {
  const { vault, near, incoming, byId } = index;
  const age = ageOf(note, vault.today);
  const out = [...new Set(note.links)].filter((id) => byId.has(id));
  const back = incoming.get(note.id) ?? [];
  const suggested = near.get(note.id)!.size === 0 ? suggestLink(index, note) : null;
  const next = note.replacedBy ? byId.get(note.replacedBy) : undefined;
  return (
    <Panel
      title="Reader"
      source={source}
      className={styles.tall}
      aria-labelledby="knowledge-reader-title"
      data-testid="knowledge-reader"
    >
      <div className={styles.noteHead}>
        <h3 id="knowledge-reader-title">{note.title}</h3>
        <Meta>
          {[
            ...(source.state === 'sample' ? ['Example data'] : []),
            KIND[note.kind],
            note.topic ?? 'no topic',
            note.origin,
          ].join(' · ')}
        </Meta>
        <StateChip tone={age === null ? 'idle' : age > limit ? 'wait' : 'ok'}>
          {age === null
            ? 'check date not known'
            : age > limit
              ? `not checked for ${plural(age, 'day')}`
              : `checked ${plural(age, 'day')} ago`}
        </StateChip>
        {note.decided ? (
          <Meta>
            Taken on {note.decided}
            {next ? `, replaced by "${next.title}"` : ', still in force'}
          </Meta>
        ) : null}
      </div>
      <div className={styles.prose} data-testid="knowledge-reader-text">
        {note.sections.map((section, i) => (
          <section key={section.heading} id={`knowledge-section-${i + 1}`} tabIndex={-1}>
            <h4>{section.heading}</h4>
            <p>{section.text}</p>
          </section>
        ))}
      </div>
      <div className={styles.buttons}>
        <Btn action={actions.check} arg={note.id} data-testid="knowledge-mark-checked">
          Mark as checked
        </Btn>
        <Btn
          variant="quiet"
          action={actions.show}
          arg={note.id}
          aria-label="Zoom the map to this note"
        >
          Zoom
        </Btn>
        <Btn
          variant="quiet"
          action={actions.close}
          data-testid="knowledge-reader-close"
          aria-label="Close details"
        >
          Close
        </Btn>
      </div>
      {message}
      {suggested ? (
        <section className={styles.block} data-testid="knowledge-suggestion">
          <h3 className={styles.blockHead}>Closest by words</h3>
          <p className={styles.copy}>
            {suggested.title}
            {suggested.topic ? `, in ${suggested.topic}` : ''}
          </p>
          <div className={styles.buttons}>
            <Btn
              action={actions.link}
              arg={`${note.id}>${suggested.id}`}
              data-testid="knowledge-link-note"
            >
              Link to it
            </Btn>
          </div>
        </section>
      ) : null}
      {out.length ? (
        <section className={styles.block}>
          <h3 className={styles.blockHead}>
            Links to <Meta>{out.length}</Meta>
          </h3>
          <NoteList
            label="Links to"
            via="link"
            action={actions.open}
            rows={rowsOf(index, out, limit)}
            most={12}
          />
        </section>
      ) : null}
      {back.length ? (
        <section className={styles.block}>
          <h3 className={styles.blockHead}>
            Linked from <Meta>{back.length}</Meta>
          </h3>
          <NoteList
            label="Linked from"
            via="link"
            action={actions.open}
            rows={rowsOf(index, back, limit)}
            most={30}
          />
        </section>
      ) : null}
      {!out.length && !back.length ? <Meta>This note has no links.</Meta> : null}
    </Panel>
  );
}
