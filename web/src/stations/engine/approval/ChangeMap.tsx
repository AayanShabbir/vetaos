import { memo, useMemo, type MouseEvent } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { useWidth } from '../../../components/deck/hooks';
import { Btn } from '../../../components/kit/kit';
import { isTestFile } from '../github/pullStatus';
import type { Review } from './evidence';
import { drawLines, LARGE, lineX, ROOMY, SMALL, type CodeLine, type MapSize } from './lineMap';
import { visible, type DiffFile } from './resultText';
import { STANCE } from './stance';
import styles from './ChangeMap.module.css';

const isCode = (path: string) => !/\.(md|txt|rst|json|ya?ml|toml|lock)$/i.test(path);

/** What tests say about a file, in words. The mark goes with them on the map. */
function testWords(file: DiffFile, untested: ReadonlySet<number> | null): { word: string; tone: string } {
  if (isTestFile(file.path)) return { word: 'is a test', tone: 'idle' };
  if (!isCode(file.path)) return { word: 'not code', tone: 'idle' };
  if (!untested) return { word: 'not known', tone: 'unknown' };
  return untested.size ? { word: `${untested.size} untested`, tone: 'wait' } : { word: 'tested', tone: 'ok' };
}

const Wave = memo(function Wave({
  file,
  code,
  untested,
  scale,
  room,
  size,
}: {
  file: DiffFile;
  code: readonly CodeLine[] | null;
  untested: ReadonlySet<number> | null;
  scale: number;
  room: number;
  size: MapSize;
}) {
  const lane = isTestFile(file.path) || !isCode(file.path) ? null : untested;
  const paths = useMemo(() => (code ? drawLines(code, lane, scale, room, size) : null), [code, lane, scale, room, size]);
  if (!paths) {
    // Only counts are known: two plain blocks, without the shape of any line.
    const add = lineX(file.additions, scale, room);
    const del = lineX(file.deletions, scale, room);
    return (
      <>
        <path className={styles.count} d={`M0.5 ${size.middle - 0.5}v${-Math.round(size.up * 0.6)}h${add}V${size.middle - 0.5}z`} />
        <path className={styles.countDel} d={`M${add + 2.5} ${size.middle + 0.5}v${Math.round(size.down * 0.9)}h${del}V${size.middle + 0.5}z`} />
        <path className={styles.gap} d={`M0 ${size.lane + 0.5}H${add + del + 2}`} />
      </>
    );
  }
  return (
    <>
      <path className={styles.same} d={paths.same} />
      <path className={styles.del} d={paths.del} />
      <path className={styles.add} d={paths.add} />
      <path className={styles.tip} d={paths.tip} />
      <path className={styles.tested} d={paths.tested} />
      <path className={styles.untested} d={paths.untested} />
      {code && !lane && isCode(file.path) && !isTestFile(file.path) ? (
        <path className={styles.gap} d={`M0 ${size.lane + 0.5}H${lineX(code.length, scale, room)}`} />
      ) : null}
    </>
  );
});

/**
 * The whole change at a glance: one row for each file on one scale of lines. Added lines go up and
 * removed ones down; below runs the lane of tests, above stand the review notes.
 */
export function ChangeMap({
  label,
  files,
  code,
  notes,
  untested,
  chosen,
  span,
  openFile,
  onPlace,
}: {
  label: string;
  files: readonly DiffFile[];
  code: ReadonlyArray<readonly CodeLine[] | null>;
  notes: readonly Review[] | null;
  untested: ReadonlyMap<string, ReadonlySet<number>> | null;
  chosen: number;
  span: { from: number; to: number } | null;
  openFile: NamedAction;
  onPlace: (file: number, line: number) => void;
}) {
  const [axis, room] = useWidth<HTMLDivElement>(320);
  const drawn = code.some(Boolean);
  const lengths = files.map((file, index) => code[index]?.length ?? file.additions + file.deletions);
  const scale = Math.max(1, ...lengths);
  const size = room <= 800 ? SMALL : drawn || files.length > 8 ? LARGE : ROOMY;
  const most = Math.max(1, ...files.map((file) => file.additions + file.deletions));

  return (
    <div className={styles.map} data-size={size.height}>
      <div className={styles.head} aria-hidden="true">
        <span>File</span>
        <div ref={axis} className={styles.axis}>
          {/* Without the text there is no line to point at: the scale is a number of changed lines. */}
          <span>{drawn ? 'line 1' : 'by count'}</span>
          <span>{Math.round(scale / 2)}</span>
          <span>{drawn ? scale : `${scale} lines`}</span>
        </div>
        <span>Changed</span>
        <span>Tests</span>
      </div>
      <ul className={styles.rows} aria-label={label}>
        {files.map((file, index) => {
          const bare = untested?.get(file.path) ?? null;
          const test = testWords(file, bare);
          const here = index === chosen;
          const lines = code[index] ?? null;
          const flags = (notes ?? []).filter((note) => note.at?.path === file.path);
          const slash = file.path.lastIndexOf('/') + 1;
          const place = (event: MouseEvent<HTMLDivElement>) => {
            if (!lines) return onPlace(index, 0);
            const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
            onPlace(index, Math.min(lines.length - 1, Math.max(0, Math.floor((x / room) * scale))));
          };
          return (
            <li key={`${index}-${file.path}`} className={styles.row} data-here={here || undefined}>
              <Btn
                variant="quiet"
                className={styles.name}
                action={openFile}
                arg={file.path}
                aria-current={here ? 'true' : undefined}
                title={visible(file.path)}
              >
                <span className={styles.folder}>{visible(file.path.slice(0, slash))}</span>
                <span className={styles.file}>{visible(file.path.slice(slash))}</span>
              </Btn>
              {/* The pointer can point at a line. The keys reach the same lines in the diff itself. */}
              <div className={styles.wave} onClick={place}>
                <svg width={room} height={size.height} aria-hidden="true">
                  <Wave file={file} code={lines} untested={bare} scale={scale} room={room} size={size} />
                  {here && span && lines ? (
                    <Bracket size={size} from={lineX(span.from, scale, room)} to={lineX(Math.min(lines.length, span.to + 1), scale, room)} />
                  ) : null}
                  {flags.map((note) => (
                    <Flag key={note.who} size={size} stance={note.stance} x={lineX(note.at!.line, scale, room)} />
                  ))}
                </svg>
              </div>
              <span className={styles.size}>
                <span>{`+${file.additions}`}</span> <span className={styles.minus}>{`−${file.deletions}`}</span>
                <span className={styles.bars} aria-hidden="true">
                  <i style={{ width: `${(file.additions / most) * 100}%` }} />
                  <i style={{ width: `${(file.deletions / most) * 100}%` }} />
                </span>
              </span>
              <span className={styles.tests} data-tone={test.tone}>
                {test.word}
              </span>
              {flags.length ? (
                <span className="sr-only">
                  {flags.map((note) => `Note: ${note.who} ${STANCE[note.stance].word}.`).join(' ')}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className={styles.key} aria-hidden="true">
        <span data-mark="add">added</span>
        <span data-mark="del">removed</span>
        {untested ? <span data-mark="untested">no test runs it</span> : <span data-mark="gap">tests not known</span>}
        {notes ? <span data-mark="note">review note</span> : null}
        {span ? <span data-mark="here">on screen below</span> : null}
      </div>
    </div>
  );
}

/** The part of the file that is on screen below. */
function Bracket({ size, from, to }: { size: MapSize; from: number; to: number }) {
  const left = from + 0.5;
  const right = Math.max(from + 8, to) - 0.5;
  const top = 1.5;
  const foot = size.height - 1.5;
  return (
    <path
      className={styles.bracket}
      d={`M${left + 5} ${top}H${left}V${foot}H${left + 5}M${right - 5} ${top}H${right}V${foot}H${right - 5}`}
    />
  );
}

/** Two shapes, so the stance reads without colour: a filled diamond is against, an open square is for. */
function Flag({ size, stance, x }: { size: MapSize; stance: Review['stance']; x: number }) {
  return (
    <g className={styles.flag} data-stance={stance}>
      <path d={`M${x + 0.5} 8V${size.middle}`} />
      {stance === 'disagree' ? <path data-solid="" d={`M${x + 0.5} -1l5 5l-5 5l-5 -5z`} /> : <path d={`M${x - 3.5} 0.5h8v8h-8z`} />}
    </g>
  );
}
