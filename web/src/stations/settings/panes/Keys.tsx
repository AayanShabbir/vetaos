import { useEffect, useMemo, useState } from 'react';
import { pressAction, type NamedAction } from '../../../actions/namedActions';
import { Panel } from '../../../components/deck';
import { Btn, Meta, Segments } from '../../../components/kit/kit';
import { settingsFacts } from '../../../settingsMetadata';
import { MOD_KEY } from '../../../shell/searchKey';
import { answerFor, buildKeyMap, KEYBOARD, type Cap, type KeyAnswer, type KeyBinding, type KeyVerdict } from '../keyMap';
import { PaneLayout, useActions, useLocalSource, type PaneProps } from '../parts';
import styles from './Keys.module.css';

const VERDICTS: Record<KeyVerdict | 'free', { glyph: string; word: string }> = {
  clear: { glyph: '●', word: 'clear' },
  shared: { glyph: '◐', word: 'shared' },
  layers: { glyph: '◐', word: 'in layers' },
  later: { glyph: '○', word: 'kept free' },
  conflict: { glyph: '◆', word: 'conflict' },
  free: { glyph: '○', word: 'free' },
};
const RANK: readonly KeyVerdict[] = ['conflict', 'layers', 'shared', 'later', 'clear'];

function Verdict({ verdict }: { verdict: KeyVerdict | 'free' }) {
  return (
    <span className={styles.verdict} data-verdict={verdict}>
      <span aria-hidden="true">{VERDICTS[verdict].glyph}</span> {VERDICTS[verdict].word}
    </span>
  );
}

const linesOf = (cap: Cap, map: readonly KeyBinding[], mod: boolean) =>
  cap.key === ''
    ? []
    : map.filter((line) => line.mod === mod && (line.key === cap.key || (!mod && line.key === cap.shifted)));

/** Lines that do the same thing for a row of keys become one: "1 to 7". */
function grouped(lines: readonly KeyBinding[]) {
  const out: (KeyBinding & { until?: string; all: string[] })[] = [];
  for (const line of lines) {
    const last = out[out.length - 1];
    if (last && last.what === line.what && last.place === line.place && last.verdict === line.verdict) {
      last.until = line.shown.replace(`${MOD_KEY}+`, '');
      last.all.push(line.key);
    } else out.push({ ...line, all: [line.key] });
  }
  return out;
}

export function Keys(pane: PaneProps) {
  const local = useLocalSource();
  const [map] = useState(() => buildKeyMap());
  const [layer, setLayer] = useState<'plain' | 'mod'>('mod');
  const [listening, setListening] = useState(false);
  const [answer, setAnswer] = useState<KeyAnswer | null>(null);

  const { choose, check } = useMemo(() => {
    const choose: NamedAction = {
      name: 'settings.keys.layer',
      label: (to) => (to === 'mod' ? `Show the keys with ${MOD_KEY}` : 'Show the single keys'),
      run: (to) => setLayer(to === 'mod' ? 'mod' : 'plain'),
    };
    const check: NamedAction = {
      name: 'settings.keys.check',
      label: () => 'Check a key',
      run: () => setListening((on) => !on),
    };
    return { choose, check };
  }, []);
  useActions(useMemo(() => [choose, check], [choose, check]));

  // While it listens, the key is only looked at: nothing else in the app may act on it.
  useEffect(() => {
    if (!listening) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        setListening(false);
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      const read = answerFor(event, map);
      if (!read) return;
      setAnswer(read);
      setLayer(event.metaKey || event.ctrlKey ? 'mod' : 'plain');
      setListening(false);
    };
    const stop = () => setListening(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', stop);
    };
  }, [listening, map]);

  const mod = layer === 'mod';
  // The layer on the keyboard comes first, then the other one, so that the list is always whole.
  const all = [mod, !mod].flatMap((held) => grouped(map.filter((line) => line.mod === held)));
  const count = (verdict: KeyVerdict) => map.filter((line) => line.verdict === verdict).length;
  const conflicts = count('conflict');
  const stations = settingsFacts('stations');

  return (
    <PaneLayout
      pane={pane}
      controls={
        <ul className={styles.stations} data-testid="settings-station-rows">
          {stations.map((station, index) => (
            <li key={station.id} data-testid={`settings-${station.id}`}>
              <span>{station.label}</span>
              <Meta>{station.value}</Meta>
              <kbd>
                {MOD_KEY}+{index + 1}
              </kbd>
            </li>
          ))}
        </ul>
      }
      detail={
        <Panel title="Is a key free?" source={local} headingLevel={3}>
          <div className={styles.check}>
            <Btn action={check} aria-pressed={listening} data-testid="settings-keys-check" data-listening={listening || undefined}>
              {listening ? '► Press any key, Tab stops' : 'Check a key'}
            </Btn>
            <div role="status" data-testid="settings-keys-answer">
              {answer ? (
                <>
                  <p className={styles.answer}>
                    <kbd>{answer.shown}</kbd> <Verdict verdict={answer.verdict} />
                  </p>
                  <Meta>{answer.uses.length ? answer.uses.map((use) => use.charAt(0).toUpperCase() + use.slice(1)).join('. ') : 'Nobody answers it, so it can have a job.'}</Meta>
                </>
              ) : (
                <Meta>Press one, and this says who answers it. Nothing else will act on that key.</Meta>
              )}
            </div>
            <Meta>Keys cannot be changed yet. They come from the list that the key sheet (?) shows.</Meta>
          </div>
        </Panel>
      }
      hero={
        <Panel
          hero
          title="Key map"
          source={local}
          actions={
            <Segments
              ariaLabel="Keys shown"
              value={layer}
              onSelect={(value) => pressAction(choose.name, value)}
              options={[
                { value: 'plain', label: 'Single keys', testId: 'settings-keys-plain' },
                { value: 'mod', label: `With ${MOD_KEY}`, testId: 'settings-keys-mod' },
              ]}
            />
          }
        >
          <p className={styles.sum} data-testid="settings-keys-sum">
            <strong data-conflict={conflicts > 0 || undefined}>
              {conflicts === 0 ? 'No conflicts' : `◆ ${conflicts} conflict${conflicts === 1 ? '' : 's'}`}
            </strong>
            <span>
              {map.length} keys in use ·{' '}
              {count('shared') > 0
                ? `${count('shared')} shared with the browser, where VetaOS answers first`
                : 'this window shares none with a browser'}
            </span>
          </p>
          <div className={styles.board} aria-hidden="true">
            {KEYBOARD.map((row, index) => (
              <div key={index} className={styles.boardRow}>
                {row.map((cap, at) => {
                  const lines = linesOf(cap, map, mod);
                  const verdict = RANK.find((name) => lines.some((line) => line.verdict === name));
                  const pressed = answer?.mod === mod && cap.key !== '' && [cap.key, cap.shifted].includes(answer.key);
                  return (
                    <span
                      key={at}
                      className={styles.cap}
                      style={{ gridColumn: `span ${cap.size}` }}
                      data-verdict={verdict}
                      data-held={(cap.key === 'mod' && mod) || undefined}
                      data-pressed={pressed || undefined}
                    >
                      <span>{cap.face}</span>
                      {verdict ? <span className={styles.mark}>{VERDICTS[verdict].glyph}</span> : null}
                      {lines[0] ? <span className={styles.job}>{(mod && stations[Number(cap.key) - 1]?.label) || lines[0].what}</span> : null}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
          <div className={styles.list}>
          <table className={styles.map}>
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">What it does</th>
                <th scope="col">Where</th>
                <th scope="col">Check</th>
              </tr>
            </thead>
            <tbody>
              {all.map((line) => (
                <tr
                    key={`${line.id}${line.what}`}
                    data-on={(answer?.mod === line.mod && line.all.includes(answer.key)) || undefined}
                  >
                  <td>
                    <kbd>{line.shown}</kbd>
                    {line.until ? `${/\d/.test(line.until) ? ' to' : ''} ${line.until}` : ''}
                  </td>
                  <td>{line.what}</td>
                  <td>{line.place}</td>
                  <td>
                    <Verdict verdict={line.verdict} />
                    {line.note ? <span className={styles.note}>{line.note}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </Panel>
      }
    />
  );
}
