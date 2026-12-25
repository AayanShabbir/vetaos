import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { useWidth } from '../../../components/deck/hooks';
import { Btn, Meta } from '../../../components/kit/kit';
import type { NamedAction } from '../../../actions/namedActions';
import { ChangeMap } from './ChangeMap';
import type { Review } from './evidence';
import { readLines, splitRows, type CodeLine } from './lineMap';
import { claimsOf, splitPatch, visible, type DiffFile } from './resultText';
import { STANCE } from './stance';
import { useNamedActions } from './useNamedActions';
import styles from './DiffView.module.css';

// What shows before "Show all", so the page stays fast.
const CUT_LINES = 400;
const CUT_CHARS = 1000;
const CUT_ROWS = 200;
const CUT_REPORT = 20_000;
/** From this width the old and the new text stand side by side. */
const SPLIT_WIDTH = 1240;

function ShowAll({ note, onClick }: { note: string; onClick: () => void }) {
  return (
    <div className={styles.cut}>
      <Meta>{note}</Meta>
      <Btn data-testid="diff-show-all" onClick={onClick}>
        Show all
      </Btn>
    </div>
  );
}

function Note({ review, line }: { review: Review; line: number }) {
  const { tone, word } = STANCE[review.stance];
  return (
    <span className={styles.note} data-line={line} data-tone={tone}>
      <b>{`${review.who} ${word}`}</b>
      {review.quote ? <q>{review.quote}</q> : null}
    </span>
  );
}

function FileDiff({
  path,
  lines,
  code,
  notes,
  untested,
  target,
  onSpan,
}: {
  path: string;
  lines: string[];
  code: readonly CodeLine[];
  notes: readonly Review[];
  untested: ReadonlySet<number> | null;
  target: { line: number } | null;
  /** The lines that are on screen now. */
  onSpan: (from: number, to: number) => void;
}) {
  const [all, setAll] = useState(false);
  const [box, width] = useWidth<HTMLDivElement>(640);
  const field = useRef<HTMLPreElement>(null);
  const split = width >= SPLIT_WIDTH;
  const long = lines.length > CUT_LINES || lines.some((line) => line.length > CUT_CHARS);
  // A place that was asked for is shown, also when it lies past the cut.
  const whole = all || (target !== null && target.line >= CUT_LINES);
  const end = whole ? code.length : Math.min(code.length, CUT_LINES);
  const words = (index: number) => {
    const { text } = code[index]!;
    return visible(whole || text.length <= CUT_CHARS ? text : `${text.slice(0, CUT_CHARS)} …`) || ' ';
  };

  const measure = useCallback(() => {
    const host = field.current;
    if (!host?.children.length || !host.clientHeight) return;
    // The rows stand in order, so the first and last one in view are found by halving.
    const rowAt = (y: number) => {
      let low = 0;
      let high = host.children.length - 1;
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if ((host.children[middle] as HTMLElement).offsetTop <= y) low = middle;
        else high = middle - 1;
      }
      return Number((host.children[low] as HTMLElement).dataset.line);
    };
    onSpan(rowAt(host.scrollTop), rowAt(host.scrollTop + host.clientHeight - 1));
  }, [onSpan]);

  useEffect(() => {
    if (!field.current || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(field.current);
    return () => observer.disconnect();
  }, [measure, split, whole]);

  useEffect(() => {
    const host = field.current;
    if (!host) return;
    if (!target) {
      // The plain header names only the file, which stands above. Any other header line stays in view.
      const head = code.filter((line) => line.kind === 'head');
      const plain = head.every((line) => /^(diff --git|index|---|\+\+\+) /.test(line.text));
      const first = host.children[head.length] as HTMLElement | undefined;
      if (plain && first && head.length) host.scrollTop = first.offsetTop;
      return;
    }
    const rows = [...host.children] as HTMLElement[];
    const row = rows.filter((item) => Number(item.dataset.line) <= target.line && item.dataset.kind).pop();
    if (row) host.scrollTop = row.offsetTop - host.clientHeight / 3;
  }, [target, split, code]);

  const row = (index: number, extra?: { side: 'left' | 'right' }) => {
    const { kind, old, now } = code[index]!;
    return {
      'data-kind': kind,
      'data-old': extra?.side === 'right' ? undefined : (old ?? ''),
      'data-now': extra?.side === 'left' ? undefined : (now ?? ''),
      'data-bare': untested?.has(index) || undefined,
      'data-here': target?.line === index || undefined,
    };
  };
  const notesAt = (from: number, to: number) =>
    notes
      .filter((note) => note.at && note.at.line >= from && note.at.line <= to)
      .map((note) => <Note key={note.who} review={note} line={to} />);

  return (
    <div ref={box} className={styles.text}>
      {long && !whole ? (
        <ShowAll
          note={`Cut to the first ${end.toLocaleString('en-US')} of ${lines.length.toLocaleString('en-US')} lines; long lines are cut too.`}
          onClick={() => setAll(true)}
        />
      ) : null}
      <pre
        ref={field}
        className={styles.code}
        data-split={split || undefined}
        tabIndex={0}
        aria-label={`Diff of ${visible(path)}`}
        onScroll={measure}
      >
        {split
          ? splitRows(code.slice(0, end)).flatMap(({ from, to, left, right }) => [
              left === right ? (
                <span key={from} className={styles.pair} data-line={from} {...row(from)}>
                  {code[from]!.kind === 'same' ? (
                    <>
                      <span {...row(from, { side: 'left' })}>{words(from)}</span>
                      <span {...row(from, { side: 'right' })} aria-hidden="true">
                        {words(from)}
                      </span>
                    </>
                  ) : (
                    <span>{words(from)}</span>
                  )}
                </span>
              ) : (
                <span key={from} className={styles.pair} data-line={from} data-kind="pair">
                  {left === null ? <span data-kind="none" /> : <span {...row(left, { side: 'left' })}>{words(left)}</span>}
                  {right === null ? <span data-kind="none" /> : <span {...row(right, { side: 'right' })}>{words(right)}</span>}
                </span>
              ),
              ...notesAt(from, to),
            ])
          : code.slice(0, end).flatMap((_, index) => [
              <span key={index} data-line={index} {...row(index)}>
                {words(index)}
              </span>,
              ...notesAt(index, index),
            ])}
      </pre>
    </div>
  );
}

export interface DiffHandle {
  /** Opens a file at a line of its diff. */
  open: (path: string, line: number) => void;
}

interface Picked {
  index: number;
  target: { line: number } | null;
}

/** The map of the whole change over the diff of the chosen file. The first file is open. */
export function DiffView({
  files,
  label,
  notes = null,
  untested = null,
  footnote,
  children,
  onOpen,
  ref,
}: {
  files: readonly DiffFile[];
  label: string;
  /** What reviewers wrote. Null when there is no source for it. */
  notes?: readonly Review[] | null;
  /** Added lines no test runs. Null when no coverage was read. */
  untested?: ReadonlyMap<string, ReadonlySet<number>> | null;
  footnote?: ReactNode;
  /** Stands beside the text of the diff. */
  children?: ReactNode;
  /** Tells the screen which file is open. */
  onOpen?: (path: string) => void;
  ref?: Ref<DiffHandle>;
}) {
  const [picked, setPicked] = useState<Picked>({ index: 0, target: null });
  const [allRows, setAllRows] = useState(false);
  const [span, setSpan] = useState<{ key: string; from: number; to: number } | null>(null);
  const index = picked.index < files.length ? picked.index : 0;
  const file = files[index];
  const code = useMemo(() => files.map((item) => (item.lines ? readLines(item.lines) : null)), [files]);
  const spanKey = `${index}-${file?.path ?? ''}`;
  const onSpan = useCallback((from: number, to: number) => setSpan({ key: spanKey, from, to }), [spanKey]);

  const open = (next: number, line: number | null) => {
    setPicked({ index: next, target: line === null ? null : { line } });
    if (next >= CUT_ROWS) setAllRows(true);
    onOpen?.(files[next]!.path);
  };
  useImperativeHandle(ref, () => ({
    open: (path, line) => {
      const next = files.findIndex((item) => item.path === path);
      if (next >= 0) open(next, line);
    },
  }));

  // Every place worth a stop, in the order of the files.
  const stops = (of: (path: string) => Iterable<number>) =>
    files.flatMap((item, at) => [...of(item.path)].sort((a, b) => a - b).map((line) => ({ at, line })));
  const noteStops = stops((path) => (notes ?? []).flatMap((note) => (note.at?.path === path ? [note.at.line] : [])));
  const bareStops = stops((path) => {
    const lines = [...(untested?.get(path) ?? [])];
    return lines.filter((line) => !lines.includes(line - 1));
  });
  const goNext = (list: typeof noteStops) => {
    const line = picked.target?.line ?? -1;
    const next = list.find((stop) => stop.at > index || (stop.at === index && stop.line > line)) ?? list[0]!;
    open(next.at, next.line);
  };

  const openFile: NamedAction = {
    name: 'approval.openFile',
    label: (path) => `Open the diff of ${path || 'a file'}`,
    blocked: (path) => (files.some((item) => item.path === path) ? null : 'Name a file of this change'),
    run: (path) => open(files.findIndex((item) => item.path === path), null),
  };
  const nextNote: NamedAction = {
    name: 'approval.nextNote',
    label: () => 'Go to the next review note',
    blocked: () => (noteStops.length ? null : 'This change has no review note'),
    run: () => goNext(noteStops),
  };
  const nextUntested: NamedAction = {
    name: 'approval.nextUntested',
    label: () => 'Go to the next line without a test',
    blocked: () => (bareStops.length ? null : 'No line without a test is known'),
    run: () => goNext(bareStops),
  };
  useNamedActions([openFile, nextNote, nextUntested]);

  if (!file) return <Meta>No file is changed.</Meta>;
  return (
    <div className={styles.diff} data-testid="diff-view">
      <ChangeMap
        label={label}
        files={allRows ? files : files.slice(0, CUT_ROWS)}
        code={code}
        notes={notes}
        untested={untested}
        chosen={index}
        span={span?.key === spanKey ? span : null}
        openFile={openFile}
        onPlace={open}
      />
      {!allRows && files.length > CUT_ROWS ? (
        <ShowAll
          note={`${CUT_ROWS} of ${files.length.toLocaleString('en-US')} files listed.`}
          onClick={() => setAllRows(true)}
        />
      ) : null}
      {footnote}
      <div className={styles.lower} data-empty={file.lines ? undefined : ''}>
        {/* Without the text of any file the map above has already said all there is. */}
        {code.some(Boolean) ? (
          <div className={styles.body}>
            <div className={styles.bar}>
              <b className={styles.path} title={file.path}>
                {visible(file.path)}
              </b>
              {bareStops.length ? <Btn action={nextUntested}>Next without test</Btn> : null}
              {noteStops.length ? <Btn action={nextNote}>Next note</Btn> : null}
            </div>
            {file.lines && code[index] ? (
              <FileDiff
                key={spanKey}
                path={file.path}
                lines={file.lines}
                code={code[index]}
                notes={(notes ?? []).filter((note) => note.at?.path === file.path)}
                untested={untested?.get(file.path) ?? null}
                target={picked.target}
                onSpan={onSpan}
              />
            ) : (
              <Meta>No diff for this file here.</Meta>
            )}
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}

/** The diff view of a patch as it came. */
export function PatchView({ patch, label }: { patch: string; label: string }) {
  const files = useMemo(() => splitPatch(patch), [patch]);
  return <DiffView label={label} files={files} />;
}

/** A report: its claims with their sources, then the whole text, so nothing in it is left out. */
export function ReportView({ report }: { report: string }) {
  const [all, setAll] = useState(false);
  const claims = useMemo(() => claimsOf(report), [report]);
  const long = report.length > CUT_REPORT || (claims?.length ?? 0) > CUT_ROWS;
  const text = all ? report : report.slice(0, CUT_REPORT);
  return (
    <>
      {long && !all ? <ShowAll note="Cut to the start of a long report." onClick={() => setAll(true)} /> : null}
      {claims ? (
        <ol className={styles.claims} aria-label="Claims and sources">
          {(all ? claims : claims.slice(0, CUT_ROWS)).map((item, i) => (
            <li key={i}>
              <p>{visible(item.claim)}</p>
              <Meta>{`Source: ${visible(item.source)}`}</Meta>
            </li>
          ))}
        </ol>
      ) : null}
      {claims ? <Meta>The report as it came:</Meta> : null}
      <pre className={styles.report} tabIndex={0} aria-label="Report text">
        {visible(text)}
      </pre>
    </>
  );
}
