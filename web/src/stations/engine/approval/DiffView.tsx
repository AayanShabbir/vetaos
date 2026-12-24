import { useMemo, useState } from 'react';
import { Btn, Meta, Row, RowList } from '../../../components/kit/kit';
import { claimsOf, splitPatch, visible, type DiffFile } from './resultText';
import styles from './DiffView.module.css';

// What shows before "Show all", so the page stays fast.
const CUT_LINES = 400;
const CUT_CHARS = 1000;
const CUT_ROWS = 200;
const CUT_REPORT = 20_000;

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

function lineClass(line: string, header: boolean) {
  if (header) return styles.meta;
  if (line.startsWith('+')) return styles.add;
  if (line.startsWith('-')) return styles.del;
  if (line.startsWith('@@')) return styles.hunk;
  return undefined;
}

function FileDiff({ path, lines }: { path: string; lines: string[] }) {
  const [all, setAll] = useState(false);
  const long = lines.length > CUT_LINES || lines.some((line) => line.length > CUT_CHARS);
  const shown = all ? lines : lines.slice(0, CUT_LINES);
  const firstHunk = lines.findIndex((line) => line.startsWith('@@'));
  const cut = (line: string) => (all || line.length <= CUT_CHARS ? line : `${line.slice(0, CUT_CHARS)} …`);
  return (
    <>
      {long && !all ? (
        <ShowAll
          note={`Cut to the first ${shown.length.toLocaleString('en-US')} of ${lines.length.toLocaleString('en-US')} lines; long lines are cut too.`}
          onClick={() => setAll(true)}
        />
      ) : null}
      <pre className={styles.code} tabIndex={0} aria-label={`Diff of ${visible(path)}`}>
        {shown.map((line, i) => (
          <span key={i} className={lineClass(line, i < firstHunk)}>
            {visible(cut(line)) || ' '}
          </span>
        ))}
      </pre>
    </>
  );
}

/** The changed files, and the diff of the chosen one. The first is open. */
export function DiffView({ files, label }: { files: readonly DiffFile[]; label: string }) {
  const [chosen, setChosen] = useState(0);
  const [allRows, setAllRows] = useState(false);
  const index = chosen < files.length ? chosen : 0;
  const file = files[index];
  if (!file) return <Meta>No file is changed.</Meta>;
  return (
    <div className={styles.diff} data-testid="diff-view">
      <div className={styles.split}>
        <div className={styles.files}>
          <RowList aria-label={label}>
            {(allRows ? files : files.slice(0, CUT_ROWS)).map((item, i) => (
              <li key={`${i}-${item.path}`}>
                <Row
                  title={visible(item.path)}
                  trailing={
                    <span className={styles.counts}>
                      <span className={styles.plus}>+{item.additions}</span>
                      <span className={styles.minus}>−{item.deletions}</span>
                    </span>
                  }
                  selected={i === index}
                  aria-current={i === index ? 'true' : undefined}
                  onClick={() => setChosen(i)}
                />
              </li>
            ))}
          </RowList>
          {!allRows && files.length > CUT_ROWS ? (
            <ShowAll note={`${CUT_ROWS} of ${files.length.toLocaleString('en-US')} files listed.`} onClick={() => setAllRows(true)} />
          ) : null}
        </div>
        <div className={styles.body}>
          {file.lines ? (
            <FileDiff key={`${index}-${file.path}`} path={file.path} lines={file.lines} />
          ) : (
            <Meta>No diff for this file here.</Meta>
          )}
        </div>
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
      <pre className={styles.code} tabIndex={0} aria-label="Report text">
        {visible(text)}
      </pre>
    </>
  );
}
