import { useEffect, useMemo, useState } from 'react';
import { Panel, type Source } from '../../../components/deck';
import { settingsFacts } from '../../../settingsMetadata';
import { Facts, PaneLayout, useBox, type PaneProps } from '../parts';
import { ABOUT, readStorageMap } from '../storageMap';
import styles from './Privacy.module.css';

const GAP = 2;
const LEAST_CELL = 6;
const MOST_CELL = 18;

/** The largest cell with which every character still fits in the box. */
function fit(total: number, width: number, height: number) {
  let cell = MOST_CELL;
  while (cell > LEAST_CELL && Math.floor(width / cell) * Math.floor(height / cell) < total) cell -= 1;
  return { cell, columns: Math.max(1, Math.floor(width / cell)) };
}

/** Room for this many characters is drawn, so that a small store looks small. */
const ROOM = 1024;

function layBlocks(keys: readonly { key: string; size: number }[], width: number, height: number) {
  const total = keys.reduce((sum, key) => sum + key.size, 0);
  const all = Math.max(ROOM, total);
  const { cell, columns } = fit(all, width, height);
  const size = cell - GAP;
  const run = (from: number, to: number) => {
    let d = '';
    for (let i = from; i < to; i += 1) {
      d += `M${(i % columns) * cell} ${Math.floor(i / columns) * cell}h${size}v${size}h-${size}z`;
    }
    return d;
  };
  const filled: { key: string; d: string }[] = [];
  let at = 0;
  for (const key of keys) {
    filled.push({ key: key.key, d: run(at, at + key.size) });
    at += key.size;
  }
  return { filled, empty: run(at, Math.max(all, columns * Math.floor(height / cell))) };
}

export function Privacy({ note, ...pane }: PaneProps & { note: string }) {
  const [reading, setReading] = useState(readStorageMap);
  const [on, setOn] = useState<string | null>(null);
  const [ref, box] = useBox(720, 360);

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
            <strong>{total === null ? 'not known' : `${total} characters`}</strong>
            <span>
              {keys ? `under ${keys.length} name${keys.length === 1 ? '' : 's'}. One square is one character` : 'It gave no list'}
            </span>
          </p>
          <div ref={ref} className={styles.map}>
            <svg width={box.width} height={box.height} aria-hidden="true">
              <path className={styles.empty} d={blocks.empty} />
              {blocks.filled.map((block, index) => (
                <path
                  key={block.key}
                  className={styles.block}
                  data-odd={index % 2 === 1 || undefined}
                  data-on={on === block.key || undefined}
                  d={block.d}
                  onPointerEnter={() => setOn(block.key)}
                  onPointerLeave={() => setOn(null)}
                />
              ))}
            </svg>
          </div>
          <table className={styles.keys} data-testid="settings-privacy-keys">
            <thead>
              <tr>
                <th scope="col">What</th>
                <th scope="col">Kept as</th>
                <th scope="col">Until</th>
                <th scope="col">Size</th>
              </tr>
            </thead>
            <tbody>
              {kept.map((key) => (
                <tr
                  key={`${key.place}${key.key}`}
                  data-on={on === key.key || undefined}
                  onPointerEnter={() => setOn(key.key)}
                  onPointerLeave={() => setOn(null)}
                >
                  <td>{key.about}</td>
                  <td>{key.key}</td>
                  <td>{key.old ? 'nothing reads it' : key.place === 'kept' ? 'you clear it' : 'the tab closes'}</td>
                  <td>{key.size}</td>
                </tr>
              ))}
              {empty.map(([name, about]) => (
                <tr key={name} data-empty>
                  <td>{about}</td>
                  <td>{name.endsWith('.') ? `${name}…` : name}</td>
                  <td>not kept now</td>
                  <td>none</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      }
    />
  );
}
