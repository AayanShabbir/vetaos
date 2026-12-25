import { useMemo } from 'react';
import { Panel } from '../../../components/deck';
import { decimals } from '../../../components/deck/format';
import { useSkinKey } from '../../../components/deck/hooks';
import { settingsFacts } from '../../../settingsMetadata';
import { GROUNDS, INKS, isUsed, LEAST, measureContrast } from '../contrast';
import { Facts, PaneLayout, useLocalSource, type PaneProps } from '../parts';
import styles from './Ground.module.css';

const one = decimals(1);

export function Ground({ note, ...pane }: PaneProps & { note: string }) {
  const local = useLocalSource();
  const skin = useSkinKey();
  // The skin key changes with the theme and the contrast setting, which change the colours.
  const grid = useMemo(() => (skin === '' ? [] : measureContrast()), [skin]);
  const used = grid.flatMap((row, g) =>
    row.flatMap((ratio, i) => (isUsed(GROUNDS[g]!, INKS[i]!) ? [{ ratio, ground: GROUNDS[g]!.name, ink: INKS[i]!.name }] : [])),
  );
  const known = used.filter((cell): cell is typeof cell & { ratio: number } => cell.ratio !== null);
  const lowest = known.reduce<(typeof known)[number] | null>((low, cell) => (low && low.ratio <= cell.ratio ? low : cell), null);
  const short = known.filter((cell) => cell.ratio < LEAST).length;
  const source = lowest ? local : { state: 'unknown' as const, asOf: null, reason: 'The colours could not be read' };

  return (
    <PaneLayout
      pane={pane}
      controls={
        <>
          <p className={styles.note} data-testid="settings-wallpaper-note">
            {note}
          </p>
          <Facts testId="settings-wallpaper-rows" rowTestId="settings-wallpaper-row" rows={settingsFacts('wallpaper')} />
        </>
      }
      detail={
        <Panel title="The hardest to read" source={source} headingLevel={3}>
          <ol className={styles.worst}>
            {[...known]
              .sort((a, b) => a.ratio - b.ratio)
              .slice(0, 6)
              .map((cell) => (
                <li key={cell.ground + cell.ink}>
                  <span>
                    {cell.ink} on {cell.ground.toLowerCase()}
                  </span>
                  <span>{one(cell.ratio)} : 1</span>
                </li>
              ))}
          </ol>
          <p className={styles.note}>Text needs {LEAST} : 1. More contrast is a switch under Appearance.</p>
        </Panel>
      }
      hero={
        <Panel hero title="Can you read it on every ground?" source={source}>
          <p className={styles.sum}>
            <strong>{lowest ? `${one(lowest.ratio)} : 1` : 'not known'}</strong>
            <span>
              {lowest
                ? short === 0
                  ? `the lowest of ${known.length} pairs, over the ${LEAST} that text needs`
                  : `the lowest. ◆ ${short} of ${known.length} pairs are under ${LEAST}`
                : 'No pair was measured'}
            </span>
          </p>
          <table className={styles.grid}>
            <caption className="sr-only">Contrast of each ink on each ground</caption>
            <thead>
              <tr>
                <th scope="col">Ground</th>
                {INKS.map((ink) => (
                  <th key={ink.name} scope="col">
                    {ink.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUNDS.map((ground, g) => (
                <tr key={ground.name} style={{ background: `var(${ground.token})` }}>
                  <th scope="row">{ground.name}</th>
                  {INKS.map((ink, i) => {
                    const ratio = grid[g]?.[i] ?? null;
                    if (!isUsed(ground, ink)) {
                      return (
                        <td key={ink.name} className={styles.unused}>
                          not used
                        </td>
                      );
                    }
                    return (
                      <td key={ink.name} style={{ color: `var(${ink.token})` }} data-lowest={(ratio !== null && ratio === lowest?.ratio) || undefined}>
                        <span className={styles.letters} aria-hidden="true">
                          Aa
                        </span>
                        <span>{ratio === null ? 'not known' : `${ratio < LEAST ? '◆ ' : ''}${one(ratio)}${ratio === lowest?.ratio ? ' lowest' : ''}`}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      }
    />
  );
}
