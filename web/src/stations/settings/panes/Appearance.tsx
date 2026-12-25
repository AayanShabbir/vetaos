import { useMemo, useState, type CSSProperties } from 'react';
import { pressAction, type NamedAction } from '../../../actions/namedActions';
import { BigNumber, Dial, Panel, Spark, Strip, type Source } from '../../../components/deck';
import { Btn, Segments } from '../../../components/kit/kit';
import { useOptics, type ThemeMode } from '../../../hooks/useOptics';
import { MOVE, setCalmMotion, useMotionLevel, type MotionLevel } from '../../../motion';
import { setEffectLevel, useEffectLevel, type EffectLevel } from '../effects';
import { Field, PaneLayout, Switch, useActions, useBox, useLocalSource, type PaneProps } from '../parts';
import { SPECIMEN } from '../sample';
import styles from './Appearance.module.css';

const MOTION_WORDS: Record<MotionLevel, string> = {
  full: 'Every move.',
  calm: 'Panels fade in together. No glitch.',
  still: 'Nothing moves. Values still change.',
};
const EFFECT_WORDS: Record<EffectLevel, string> = {
  full: 'The hero glows and has scanlines.',
  calm: 'Half the glow, no scanlines.',
  still: 'No glow, no scanlines.',
};
const LEVELS = ['full', 'calm', 'still'] as const;
const levels = (testId: string) =>
  LEVELS.map((value) => ({
    value,
    label: value.charAt(0).toUpperCase() + value.slice(1),
    testId: `${testId}-${value}`,
  }));

/** cubic-bezier(0.22, 1, 0.36, 1), the one easing of the app: how far a move is at a part of its time. */
function eased(time: number): number {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i += 1) {
    const t = (low + high) / 2;
    const x = 3 * (1 - t) ** 2 * t * 0.22 + 3 * (1 - t) * t ** 2 * 0.36 + t ** 3;
    if (x < time) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  return 3 * (1 - t) ** 2 * t + 3 * (1 - t) * t ** 2 + t ** 3;
}

interface Curve {
  from: number;
  length: number;
  shape: 'ease' | 'line' | 'cut';
}
interface Lane {
  id: string;
  name: string;
  what: string;
  curves: readonly Curve[];
  /** Why it is off, or null. */
  off: string | null;
}

const PANELS = 10;

/** What each move does at this level, from the numbers and rules of web/src/motion. */
function lanesFor(level: MotionLevel): Lane[] {
  const still = level === 'still';
  const calm = level === 'calm';
  const one = (length: number, shape: Curve['shape']): Curve[] => (still ? [] : [{ from: 0, length, shape }]);
  const off = still ? 'at once' : null;
  return [
    { id: 'snap', name: 'Snap', what: 'Answer to a press', curves: one(MOVE.snap, 'line'), off },
    { id: 'cut', name: 'Glitch', what: 'A value breaks', curves: calm ? [] : one(MOVE.cut, 'cut'), off: off ?? (calm ? 'no glitch' : null) },
    { id: 'draw', name: 'Draw', what: 'A line appears', curves: one(MOVE.draw, 'ease'), off },
    { id: 'settle', name: 'Settle', what: 'A number changes', curves: one(MOVE.settle, 'ease'), off },
    {
      id: 'assemble',
      name: 'Assemble',
      what: calm ? 'Panels fade in together' : `${PANELS} panels, ${MOVE.step} ms apart`,
      curves: calm
        ? one(MOVE.draw, 'line')
        : still
          ? []
          : Array.from({ length: PANELS }, (_, i) => ({ from: i * MOVE.step, length: MOVE.assemble, shape: 'ease' as const })),
      off,
    },
  ];
}

const SPAN = 750;
const STEPS = 48;
/** The jumps of the glitch, in the order and at the quarters of motion.module.css. */
const JUMPS = [0.2, 0.86, 0.36, 0.7, 0.5];

function curvePath({ from, length, shape }: Curve, width: number, height: number): string {
  const x = (ms: number) => ((ms / SPAN) * width).toFixed(1);
  const y = (part: number) => (height - 1 - part * (height - 2)).toFixed(1);
  if (shape === 'cut') {
    return JUMPS.map((part, i) => `${i ? 'V' : `M${x(0)} ${y(0.5)}V`}${y(part)}H${x(from + Math.min(1, (i + 1) / 4) * length)}`).join('') + `V${y(0.5)}H${width}`;
  }
  if (shape === 'line') return `M${x(from)} ${y(0)}L${x(from + length)} ${y(1)}H${width}`;
  const points = Array.from({ length: STEPS + 1 }, (_, i) => `${x(from + (i / STEPS) * length)} ${y(eased(i / STEPS))}`);
  return `M${points.join('L')}H${width}`;
}

function LanePlot({ lane, run, playing }: { lane: Lane; run: number; playing: boolean }) {
  const [ref, box] = useBox(480, 80);
  const { width, height } = box;
  const end = Math.max(0, ...lane.curves.map((curve) => curve.from + curve.length));
  const line = lane.curves.map((curve) => curvePath(curve, width, height)).join('');
  const area = lane.id === 'cut' ? '' : lane.curves.map((curve) => `${curvePath(curve, width, height)}V${height}H0Z`)[0];
  return (
    <div ref={ref} className={styles.plot} data-off={lane.off ? '' : undefined}>
      <svg width={width} height={height} aria-hidden="true">
        {[0, 150, 300, 450, 600, 750].map((ms) => (
          <path key={ms} className={styles.tick} d={`M${Math.min(width - 0.5, Math.round((ms / SPAN) * width) + 0.5)} 0V${height}`} />
        ))}
        {lane.off ? (
          <path className={styles.flat} d={`M0.5 ${height}V1.5H${width}`} />
        ) : (
          <>
            {area ? <path className={styles.area} d={area} /> : null}
            <path className={styles.curve} d={line} />
            <path className={styles.end} d={`M${((end / SPAN) * width).toFixed(1)} 0V${height}`} />
          </>
        )}
      </svg>
      {playing && !lane.off ? (
        <svg key={run} className={styles.play} width={width} height={height} aria-hidden="true">
          <path d={line} />
        </svg>
      ) : null}
      {lane.off ? null : (
        <span className={styles.endWord} style={{ left: `${(end / SPAN) * 100}%` }} data-side={end > SPAN * 0.8 ? 'left' : undefined}>
          {end} ms
        </span>
      )}
    </div>
  );
}

const SAMPLE: Source = { state: 'sample', asOf: null, reason: 'Made-up numbers, to look at the skin' };

export function Appearance(pane: PaneProps) {
  const local = useLocalSource();
  const { optics, setTheme, setReducedMotion, setReduceTransparency, setHighContrast } = useOptics();
  const motion = useMotionLevel();
  const effects = useEffectLevel();
  const [run, setRun] = useState(0);
  const [systemStill] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  const actions = useMemo(() => {
    const system = 'Your system asks for reduced motion, and that wins';
    return {
      theme: {
        name: 'settings.theme.set',
        label: (theme) => `Use the ${theme} theme`,
        run: (theme) => setTheme(theme === 'light' ? 'light' : 'dark'),
      },
      motion: {
        name: 'motion.set',
        label: (level) => `Set motion to ${level}`,
        blocked: (level) =>
          !LEVELS.some((known) => known === level) ? 'Say full, calm or still' : systemStill && level !== 'still' ? system : null,
        run: (level) => {
          if (level !== 'still') setCalmMotion(level === 'calm');
          setReducedMotion(level === 'still');
        },
      },
      effects: {
        name: 'settings.effects.set',
        label: (level) => `Set effects to ${level}`,
        blocked: (level) => (LEVELS.some((known) => known === level) ? null : 'Say full, calm or still'),
        run: (level) => setEffectLevel(level as EffectLevel),
      },
      reduce: {
        name: 'settings.motion.reduce',
        label: () => 'Reduce motion',
        blocked: () => (systemStill ? system : null),
        run: () => setReducedMotion(!optics.reducedMotion),
      },
      contrast: {
        name: 'settings.contrast.toggle',
        label: () => 'More contrast',
        run: () => setHighContrast(!optics.highContrast),
      },
      transparency: {
        name: 'settings.transparency.toggle',
        label: () => 'Reduce transparency',
        run: () => setReduceTransparency(!optics.reduceTransparency),
      },
      play: {
        name: 'settings.motion.play',
        label: () => 'Play the moves',
        blocked: () => (motion === 'still' ? 'Motion is still, so there is nothing to play' : null),
        run: () => setRun((n) => n + 1),
      },
    } satisfies Record<string, NamedAction>;
  }, [optics, motion, systemStill, setTheme, setReducedMotion, setReduceTransparency, setHighContrast]);
  useActions(useMemo(() => Object.values(actions), [actions]));

  const lanes = lanesFor(motion);
  const press = (action: NamedAction) => (value: string) => void pressAction(action.name, value);

  return (
    <PaneLayout
      pane={pane}
      controls={
        <div className={styles.controls} data-testid="settings-appearance-controls">
          <Field label="Theme">
            <Segments<ThemeMode>
              ariaLabel="Theme"
              value={optics.theme}
              onSelect={press(actions.theme)}
              options={[
                { value: 'dark', label: 'Dark', testId: 'settings-theme-dark' },
                { value: 'light', label: 'Light', testId: 'settings-theme-light' },
              ]}
            />
          </Field>
          <Field
            label="Motion"
            note={systemStill ? 'Your system asks for this, and it wins.' : MOTION_WORDS[motion]}
          >
            <Segments<MotionLevel>
              ariaLabel="Motion level"
              value={motion}
              onSelect={press(actions.motion)}
              options={levels('settings-motion')}
            />
          </Field>
          <Field label="Effects" note={EFFECT_WORDS[effects]}>
            <Segments<EffectLevel>
              ariaLabel="Effect level"
              value={effects}
              onSelect={press(actions.effects)}
              options={levels('settings-effects')}
            />
          </Field>
          <div className={styles.switches}>
            <Switch label="Reduce motion" on={optics.reducedMotion} action={actions.reduce} testId="settings-toggle-reduced-motion" />
            <Switch label="More contrast" on={optics.highContrast} action={actions.contrast} testId="settings-toggle-high-contrast" />
            <Switch
              label="Reduce transparency"
              on={optics.reduceTransparency}
              action={actions.transparency}
              testId="settings-toggle-reduced-transparency"
            />
          </div>
        </div>
      }
      detail={
        <Panel title="The skin on real parts" source={SAMPLE} headingLevel={3}>
          <div className={styles.specimen}>
            <Dial label="Load" value={SPECIMEN.load} max={100} unit="%" usual={[30, 70]} />
            <div>
              <BigNumber label="Runs" value={SPECIMEN.runs} change={{ by: 4, over: 'since yesterday' }} />
              <Spark label="Per hour" values={SPECIMEN.hours} />
              <Strip label="State" moments={SPECIMEN.states} />
            </div>
          </div>
        </Panel>
      }
      hero={
        <Panel
          hero
          title="What moves, and for how long"
          source={local}
          actions={
            <Btn action={actions.play} data-testid="settings-motion-play">
              Play the moves
            </Btn>
          }
        >
          <ol className={styles.scope} data-level={motion} style={{ '--span': `${SPAN}ms` } as CSSProperties}>
            {lanes.map((lane) => (
              <li key={lane.id} data-lane={lane.id}>
                <div className={styles.laneName}>
                  <strong>{lane.name}</strong>
                  <span>{lane.what}</span>
                  {lane.off ? <span className={styles.off}>○ {lane.off}</span> : null}
                </div>
                <LanePlot lane={lane} run={run} playing={run > 0} />
              </li>
            ))}
            <li className={styles.axis} aria-hidden="true">
              <div />
              <div>
                {[0, 150, 300, 450, 600].map((ms) => (
                  <span key={ms} style={{ left: `${(ms / SPAN) * 100}%` }}>
                    {ms}
                  </span>
                ))}
                <span data-last="">750 ms</span>
              </div>
            </li>
          </ol>
        </Panel>
      }
    />
  );
}
