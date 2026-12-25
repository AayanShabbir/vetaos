import { useStation } from '../useStation';
import { vetaKeys } from '../veta/keys';
import styles from '../CommandPalette.module.css';
import { VERBS } from './grammar';
import { screenKeys, SHELL_KEYS, type KeyLine } from './keys';

function KeyTable({ title, lines }: { title: string; lines: readonly KeyLine[] }) {
  return (
    <section aria-label={title}>
      <h2 className={styles.sheetTitle}>{title}</h2>
      <dl className={styles.sheetList}>
        {lines.map((line) => (
          <div key={`${line.keys} ${line.what}`} data-later={line.later}>
            <dt>
              <kbd className={styles.key}>{line.keys}</kbd>
            </dt>
            <dd>{line.what}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The keys that work on the screen behind this dialog, and the words of the command line. */
export function KeySheet() {
  const { activeDomain, activeEngineTab, subView, previousStation, onVeta, vetaScreen } = useStation();
  const here = onVeta ? vetaKeys(vetaScreen) : screenKeys({ domain: activeDomain, tab: activeEngineTab, subView, previous: previousStation });
  return (
    <div className={styles.sheet} data-testid="key-sheet">
      <KeyTable title={here.title} lines={here.lines} />
      <KeyTable title="On every screen" lines={SHELL_KEYS} />
      <section aria-label="Command line" className={styles.wide}>
        <h2 className={styles.sheetTitle}>Command line</h2>
        <dl className={styles.sheetCommands}>
          {VERBS.map((item) => (
            <div key={item.verb}>
              <dt>{item.usage}</dt>
              <dd>{item.about}</dd>
            </div>
          ))}
          <div>
            <dt>runs failed | open</dt>
            <dd>Open the first of a list</dd>
          </div>
          <div>
            <dt>an action’s name</dt>
            <dd>Press that button</dd>
          </div>
        </dl>
      </section>
      <p className={styles.note}>Single keys rest while you type.</p>
    </div>
  );
}
