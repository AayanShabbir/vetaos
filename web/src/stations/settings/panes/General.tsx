import { useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { NamedAction } from '../../../actions/namedActions';
import { pressAction } from '../../../actions/namedActions';
import { Ladder, Panel } from '../../../components/deck';
import { Btn, StateChip } from '../../../components/kit/kit';
import { useMotionLevel } from '../../../motion';
import { settingsFacts } from '../../../settingsMetadata';
import { ColdStart, Room, type BootCheck } from '../../../shell/boot';
import { BOOT_TIMES, dayGreeting, greet, planBoot, readOwnerName, saveOwnerName } from '../../../shell/boot/bootPlan';
import { GROUNDS, INKS, isUsed, LEAST, measureContrast } from '../contrast';
import { Facts, Field, PaneLayout, useActions, useBox, useLocalSource, type PaneProps } from '../parts';
import { readStorageMap } from '../storageMap';
import styles from './General.module.css';

type Found = 'good' | 'bad' | 'unknown';

/** Good only when every pair that is in use was measured and is clear. */
function readContrast(): Found {
  const used = measureContrast().flatMap((row, g) => row.filter((_, i) => isUsed(GROUNDS[g]!, INKS[i]!)));
  if (used.some((ratio) => ratio !== null && ratio < LEAST)) return 'bad';
  return used.includes(null) ? 'unknown' : 'good';
}

/** Four things this page can check here and now, without asking anyone. */
const CHECKS: readonly { id: string; label: string; words: Partial<Record<Found, string>>; test: () => Found }[] = [
  {
    id: 'store',
    label: 'Settings store',
    words: { good: 'readable', bad: 'blocked' },
    test: () => (readStorageMap().keys ? 'good' : 'bad'),
  },
  {
    id: 'contrast',
    label: 'Text contrast',
    words: { good: 'all clear', bad: 'too low', unknown: 'not measured' },
    test: readContrast,
  },
  // Only that the browser has them. Neither is opened for this.
  {
    id: 'canvas',
    label: 'Graphics',
    words: { good: 'supported', bad: 'missing' },
    test: () => (typeof CanvasRenderingContext2D === 'function' ? 'good' : 'bad'),
  },
  {
    id: 'sound',
    label: 'Sound output',
    words: { good: 'supported', bad: 'missing' },
    test: () => (typeof AudioContext === 'function' ? 'good' : 'bad'),
  },
];
/** The start knows two answers. What was not measured is not ok. */
const stateOf = (found: Found) => (found === 'good' ? 'ok' : 'off');
/** The app works without any of these, so none of them is red. */
const TONES = { good: 'ok', bad: 'wait', unknown: 'idle' } as const satisfies Record<Found, string>;
const BOOT_CHECKS: readonly BootCheck[] = CHECKS.map(({ id, label, test }) => ({
  id,
  label,
  run: async () => stateOf(test()),
}));

const HOURS = [
  { at: '05 to 12', hour: 5 },
  { at: '12 to 18', hour: 12 },
  { at: '18 to 23', hour: 18 },
  { at: '23 to 05', hour: 23 },
] as const;
const atHour = (hour: number) => new Date(2000, 0, 1, hour);

const PLANS = [
  { id: 'full', label: 'First of day' },
  { id: 'short', label: 'After that' },
  { id: 'line', label: 'Still' },
] as const;

export function General(pane: PaneProps) {
  const id = useId();
  const local = useLocalSource();
  const level = useMotionLevel();
  const [name, setName] = useState(() => readOwnerName() ?? '');
  const [kept, setKept] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [now] = useState(() => new Date());
  const [checks] = useState(() => CHECKS.map((check) => ({ ...check, found: check.test() })));
  const [ref, box] = useBox();

  const { set, clear, start } = useMemo(() => {
    const keep = (next: string) => {
      setName(next);
      saveOwnerName(next);
      setKept((readOwnerName() ?? '') === next.trim());
    };
    const set: NamedAction = { name: 'settings.name.set', label: (next) => `Call you ${next || 'operator'}`, run: keep };
    const clear: NamedAction = { name: 'settings.name.clear', label: () => 'Forget your name', run: () => keep('') };
    const start: NamedAction = { name: 'settings.start.play', label: () => 'Play the start', run: () => setPlaying(true) };
    return { set, clear, start };
  }, []);
  useActions(useMemo(() => [set, clear, start], [set, clear, start]));

  const called = name.trim() || 'operator';
  const words = greet(checks.map((check) => stateOf(check.found)), called, now);
  const next = planBoot('auto', level, now);
  // The opening at the far end of the room holds the words, as in the start itself.
  const a = Math.min(264, box.width / 2 - 24);
  const b = Math.min(148, box.height / 2 - 24);

  return (
    <>
      <PaneLayout
        pane={pane}
        controls={
          <>
            <Field
              label="What the app calls you"
              note={
                kept
                  ? name.trim()
                    ? 'Kept in this browser only.'
                    : 'Empty: the app says “operator”.'
                  : 'Not kept: the browser blocks storage.'
              }
            >
              <span className={styles.nameLine}>
                <input
                  id={id}
                  aria-label="What the app calls you"
                  data-testid="settings-owner-name"
                  className={styles.name}
                  value={name}
                  maxLength={40}
                  placeholder="operator"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => pressAction(set.name, event.currentTarget.value)}
                />
                {name ? (
                  <Btn action={clear} data-testid="settings-owner-name-clear">
                    Clear
                  </Btn>
                ) : null}
              </span>
            </Field>
            <Facts testId="settings-general-rows" rows={settingsFacts('general')} />
          </>
        }
        detail={
          <Panel title="When it says what" source={local} headingLevel={3}>
            <dl className={styles.hours}>
              {HOURS.map(({ at, hour }) => {
                const line = dayGreeting(atHour(hour));
                const here = line === dayGreeting(now);
                return (
                  <div key={at} data-now={here || undefined}>
                    <dt>{at}</dt>
                    <dd>
                      {line}, {called}.
                    </dd>
                    <dd>{here ? '◂ now' : ''}</dd>
                  </div>
                );
              })}
            </dl>
            <Ladder
              label="How long the start takes"
              unit="ms"
              max={3000}
              rows={PLANS.map(({ id: plan, label }) => ({
                id: plan,
                label,
                value: BOOT_TIMES[plan].end,
                signal: plan === next ? { tone: 'ok', word: 'your next start' } : undefined,
              }))}
            />
          </Panel>
        }
        hero={
          <Panel
            hero
            title="How it starts"
            source={local}
            actions={
              <Btn action={start} data-testid="settings-start-play">
                Play the start
              </Btn>
            }
          >
            <div ref={ref} className={styles.stage}>
              <Room
                bays={checks.map((check) => stateOf(check.found))}
                width={box.width}
                height={box.height}
                a={a}
                b={b}
              />
              <div className={styles.console} style={{ width: 2 * a, height: 2 * b }}>
                <p className={styles.greeting} data-testid="settings-greeting">
                  <span>{words.state}</span>
                  {words.hello ? <strong>{words.hello}</strong> : null}
                </p>
                <ol className={styles.checks}>
                  {checks.map((check, index) => (
                    <li key={check.id}>
                      <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                      <span>{check.label}</span>
                      <StateChip tone={TONES[check.found]}>{check.words[check.found]}</StateChip>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </Panel>
        }
      />
      {playing
        ? createPortal(
            <ColdStart
              checks={BOOT_CHECKS}
              name={called}
              mode="full"
              onDone={() => {
                setPlaying(false);
                requestAnimationFrame(() =>
                  document.querySelector<HTMLElement>('[data-testid="settings-start-play"]')?.focus(),
                );
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}
