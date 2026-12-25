import { useEffect, useMemo, useState } from 'react';
import { Panel, type Source } from '../../../components/deck';
import { whole } from '../../../components/deck/format';
import { settingsFacts } from '../../../settingsMetadata';
import { Facts, PaneLayout, useBox, type PaneProps } from '../parts';
import { ABOUT, readStorageMap } from '../storageMap';
import styles from './Privacy.module.css';

const GAP = 2;
const LEAST_CELL = 5;
const MOST_CELL = 28;
/** Room for the numbers under the blocks. */
const LINE = 24;

/** Room for this many characters is drawn, so that a small store looks small. */
const ROOM = 1024;

/**
 * One square for each character. The blocks run on from line to line like text, and each has its number where it
 * starts, on a line of its own under the squares, so that it can be found in the list.
 */
function layBlocks(keys: readonly { key: string; size: number }[], width: number, height: number) {
  const total = keys.reduce((sum, key) => sum + key.size, 0);
  const all = Math.max(ROOM, total);
  // The largest square with which they all fit. A line of squares is as high as five of them.
  const rowsAt = (cell: number) => Math.ceil(all / (Math.floor(width / cell) * 4));
  let cell = MOST_CELL;
  while (cell > LEAST_CELL && rowsAt(cell) * (4 * cell + LINE) > height) cell -= 1;
  const columns = Math.max(1, Math.floor(width / cell));
  const size = cell - GAP;
  // Down four, then one to the right.
  const place = (i: number) => {
    const band = Math.floor(i / (columns * 4));
    const inBand = i % (columns * 4);
    return { x: Math.floor(inBand / 4) * cell, y: band * (4 * cell + LINE) + (inBand % 4) * cell, foot: band * (4 * cell + LINE) + 4 * cell };
  };
  const run = (from: number, to: number) => {
    let d = '';
    for (let i = from; i < to; i += 1) {
      const { x, y } = place(i);
      d += `M${x} ${y}h${size}v${size}h-${size}z`;
    }
    return d;
  };
  const filled: { key: string; d: string; x: number; y: number; number: number | null }[] = [];
  let at = 0;
  let last = { x: -100, y: -1 };
  keys.forEach((key, index) => {
    const { x, foot } = place(at);
    // A number has room, or it is left out: the list lights the block.
    const clear = foot !== last.y || x - last.x >= 24;
    if (clear) last = { x, y: foot };
    filled.push({ key: key.key, d: run(at, at + key.size), x, y: foot + 14, number: clear ? index + 1 : null });
    at += key.size;
  });
  return { filled, empty: run(at, all), height: rowsAt(cell) * (4 * cell + LINE) };
}

export function Privacy({ note, ...pane }: PaneProps & { note: string }) {
  const [reading, setReading] = useState(readStorageMap);
  const [on, setOn] = useState<string | null>(null);
  const [ref, box] = useBox(720, 240);

  useEffect(() => {
    const read = () => setReading(readStorageMap());
    window.addEventListener('storage', read);
    window.addEventListener('focus', read);
    return () => {
      window.removeEventListener('storage', read);
      window.removeEventListener('focus', read);
    };
  }, []);

  const { keys } = reading;
  const total = keys?.reduce((sum, key) => sum + key.size, 0) ?? null;
  const source: Source = keys
    ? { state: 'live', asOf: reading.readAt }
    : { state: 'unknown', asOf: null, reason: 'The browser blocks its storage' };

  const kept = keys ?? [];
  const empty = keys ? ABOUT.filter(([name]) => !keys.some((key) => key.key.startsWith(name))) : [];
  const blocks = useMemo(
    () => layBlocks(keys ?? [], box.width, box.height),
    [keys, box.width, box.height],
  );

  return (
    <PaneLayout
      pane={pane}
      controls={
        <>
          <p className={styles.note} data-testid="settings-privacy-note">
            {note}
          </p>
          <Facts testId="settings-privacy-rows" rowTestId="settings-privacy-row" rows={settingsFacts('privacy')} />
        </>
      }
      hero={
        <Panel hero title="What this browser keeps" source={source}>
          <p className={styles.sum}>
            <strong>{total === null ? 'not known' : `${whole(total)} characters`}</strong>
            <span>
              {keys ? `under ${keys.length} name${keys.length === 1 ? '' : 's'}. One square is one character${total! < ROOM ? `, with room drawn for ${whole(ROOM)}` : ''}` : 'It gave no list'}
            </span>
          </p>
          <div ref={ref} className={styles.map} data-empty={kept.length === 0 || undefined}>
            <svg width={box.width} height={blocks.height} aria-hidden="true">
              <path className={styles.empty} d={blocks.empty} />
              {blocks.filled.map((block, index) => (
                <g key={block.key} data-odd={index % 2 === 1 || undefined} data-on={on === block.key || undefined}>
                  <path
                    className={styles.block}
                    d={block.d}
                    onPointerEnter={() => setOn(block.key)}
                    onPointerLeave={() => setOn(null)}
                  />
                  {block.number === null ? null : (
                    <text x={block.x} y={block.y}>
                      {block.number}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>
          {kept.length > 0 ? (
            <table className={styles.keys} data-testid="settings-privacy-keys">
              <thead>
                <tr>
                  <th scope="col">No.</th>
                  <th scope="col">What</th>
                  <th scope="col">Kept as</th>
                  <th scope="col">Until</th>
                  <th scope="col">Size</th>
                </tr>
              </thead>
              <tbody>
                {kept.map((key, index) => (
                  <tr
                    key={`${key.place}${key.key}`}
                    data-on={on === key.key || undefined}
                    onPointerEnter={() => setOn(key.key)}
                    onPointerLeave={() => setOn(null)}
                  >
                    <td>{index + 1}</td>
                    <td>{key.about}</td>
                    <td>{key.key}</td>
                    <td>{key.old ? 'nothing reads it' : key.place === 'kept' ? 'you clear it' : 'the tab closes'}</td>
                    <td>{whole(key.size)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {empty.length > 0 ? (
            <div className={styles.none} data-alone={kept.length === 0 || undefined}>
              <h3>Can be kept here, and is not now</h3>
              <ul data-testid="settings-privacy-none">
                {empty.map(([name, about]) => (
                  <li key={name}>
                    <span>{about}</span>
                    {kept.length === 0 ? <span>{name.endsWith('.') ? `${name}*` : name}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Panel>
      }
    />
  );
}
