import { useEffect, useRef, type ReactNode } from 'react';
import type { SourceState, Tone } from './data';
import styles from '../CommandPalette.module.css';

const SOURCE: Record<SourceState, [glyph: string, word: string]> = {
  live: ['●', 'LIVE'],
  stale: ['○', 'STALE'],
  sample: ['○', 'SAMPLE'],
  unknown: ['?', 'UNKNOWN'],
};
const GLYPH: Record<Tone, string> = { run: '●', ok: '●', wait: '◆', fail: '▲', idle: '○' };
const TONE: Record<Tone, string | undefined> = {
  run: styles.toneRun,
  ok: styles.toneOk,
  wait: styles.toneWait,
  fail: styles.toneFail,
  idle: styles.toneIdle,
};

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour12: false });

export function SourceTag({ source, readAt }: { source: SourceState; readAt?: string | null }) {
  const [glyph, word] = SOURCE[source];
  return (
    <span className={styles.source} data-source={source}>
      <span aria-hidden="true">{glyph}</span> {word}
      {readAt ? ` · read ${clock(readAt)}` : ''}
    </span>
  );
}

export function ToneMark({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`${styles.word} ${TONE[tone] ?? ''}`}>
      <span aria-hidden="true">{GLYPH[tone]}</span> {children}
    </span>
  );
}

function Marked({ text, at }: { text: string; at?: readonly number[] }) {
  if (!at?.length) return <>{text}</>;
  const marked = new Set(at);
  // Runs of matched and other letters, so a word stays one piece of text.
  const parts: { text: string; on: boolean }[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const on = marked.has(i);
    const last = parts.at(-1);
    if (last?.on === on) last.text += text[i];
    else parts.push({ text: text[i]!, on });
  }
  return (
    <>
      {parts.map((part, i) => (part.on ? <b key={i}>{part.text}</b> : part.text))}
    </>
  );
}

export interface ResultRow {
  id: string;
  label: string;
  at?: readonly number[];
  detail?: string;
  tone?: Tone;
  word?: string;
  key?: string;
  command?: string;
  /** Enter can do nothing with it now. */
  off?: boolean;
}

export interface ResultGroup {
  title: string;
  source?: SourceState;
  readAt?: string | null;
  note?: string | null;
  rows: readonly ResultRow[];
  more?: number;
}

export const LIST_ID = 'command-palette-results';
export const rowId = (id: string) => `command-row-${id.replace(/[^\w-]/g, '_')}`;

export function Results({
  label,
  groups,
  activeId,
  onPick,
}: {
  label: string;
  groups: readonly ResultGroup[];
  activeId: string | null;
  onPick: (id: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeId) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  return (
    <div ref={list} id={LIST_ID} className={styles.results} role="listbox" aria-label={label}>
      {groups.map((group) => (
        <div key={group.title} role="group" aria-label={group.title} className={styles.group}>
          <div className={styles.groupHead} role="presentation">
            <span>{group.title}</span>
            {group.source ? <SourceTag source={group.source} readAt={group.readAt} /> : null}
          </div>
          {group.rows.map((row) => (
            <div
              key={row.id}
              id={rowId(row.id)}
              role="option"
              aria-selected={row.id === activeId}
              aria-disabled={row.off || undefined}
              className={styles.row}
              data-row={row.id}
              // The line keeps the focus, so typing goes on after a click.
              onMouseDown={(event) => event.preventDefault()}
              // The second half of a double click is no answer to “press again”.
              onClick={(event) => {
                if (event.detail < 2) onPick(row.id);
              }}
            >
              <span className={styles.rowLabel}>
                <Marked text={row.label} at={row.at} />
              </span>
              {row.detail ? <span className={styles.rowDetail}>{row.detail}</span> : null}
              {row.word ? <ToneMark tone={row.tone ?? 'idle'}>{row.word}</ToneMark> : null}
              {row.key ? <kbd className={styles.key}>{row.key}</kbd> : null}
              {!row.key && row.command ? <span className={styles.rowCommand}>:{row.command}</span> : null}
            </div>
          ))}
          {group.more ? <p className={styles.note}>{group.more} more. Type to narrow the list.</p> : null}
          {group.note ? <p className={styles.note}>{group.note}</p> : null}
        </div>
      ))}
    </div>
  );
}
