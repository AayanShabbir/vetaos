import { useMemo, type CSSProperties, type KeyboardEvent } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { BODY_COLORS } from '../../../body/bodyPalette';
import { Panel } from '../../../components/deck';
import { Segments } from '../../../components/kit/kit';
import { bodyStateFrom } from '../fit/bodyState';
import { FRESH, hitBy, REASON_WORDS, REST_WORD, restOf, TIRED } from '../fit/facts';
import { REGION_NAMES, REGIONS, type RegionId } from '../fit/regions';
import type { Fitness, Lens } from '../useFitness';
import { BodyHero } from './BodyHero';
import { RAILS, type Side } from './rails';
import styles from './Body.module.css';

const LENSES = [
  { value: 'recovery', label: 'Recovery' },
  { value: 'strain', label: 'Strain' },
] as const;

const percent = (value: number) => Math.round(value * 100);
/** The swatch colour comes from the body palette, the one place where the figure's colours live. */
const swatch = (color: string) => ({ '--swatch': color }) as CSSProperties;
const list = (ids: readonly RegionId[]) => ids.map((id) => REGION_NAMES[id].toLowerCase()).join(', ');

/** The answer in one line: what is tired now, or what the plan runs into. */
function answer({ day, planned, source }: Fitness): { tired: boolean; head: string; more: string } {
  const at = (rest: string) => REGIONS.filter((id) => restOf(day.regions[id].recovery) === rest);
  const tired = at('tired');
  const unknown = at('unknown').length;
  const gap =
    (unknown ? `, ${unknown} not known` : '') +
    (day.overall.reason === 'unknown_exercise' ? '. A lift in the log is not in the table' : '');
  if (planned) {
    const hit = hitBy(planned);
    if (!hit.length) return { tired: false, head: 'The plan adds no load', more: 'Its weights come to 0 kg' };
    const blind = hit.filter((id) => day.regions[id].recovery === null).length;
    const both = hit.filter((id) => tired.includes(id));
    return {
      tired: both.length > 0,
      head: both.length
        ? `The plan hits ${both.length} tired ${both.length === 1 ? 'region' : 'regions'}`
        : `The plan hits ${hit.length} ${hit.length === 1 ? 'region' : 'regions'}`,
      more:
        list(both.length ? both : hit) +
        (blind ? `. Recovery not known for ${blind} of ${hit.length}` : '') +
        (planned.overall.added === null ? '. Load not known without your body weight' : ''),
    };
  }
  if (unknown === REGIONS.length) {
    const { reason } = day.overall;
    return {
      tired: false,
      head: 'Recovery is not known',
      more: source.state === 'unknown' || !reason ? 'Log a set to begin' : REASON_WORDS[reason],
    };
  }
  return {
    tired: tired.length > 0,
    head: tired.length
      ? `${tired.length} of ${REGIONS.length} regions are tired`
      : unknown
        ? `None of ${REGIONS.length - unknown} known regions is tired`
        : 'No region is tired',
    more: (tired.length ? list(tired) : `${at('fresh').length} fresh, ${at('resting').length} recovering`) + gap,
  };
}

function Rail({ side, fitness }: { side: Side; fitness: Fitness }) {
  const { actions, day, lens, planned, region: selected } = fitness;
  const rail = RAILS[side];
  const hits = planned ? hitBy(planned) : [];
  // One stop for the Tab key in each rail; the arrows walk through it.
  const stop = rail.includes(selected) ? selected : rail[0];
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const from = buttons.indexOf(event.target as HTMLButtonElement);
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (to === undefined || from < 0) return;
    event.preventDefault();
    const next = buttons[Math.min(buttons.length - 1, Math.max(0, to))];
    next?.focus();
    next?.click();
  };
  return (
    <div
      className={styles.rail}
      data-side={side}
      role="group"
      aria-label={side === 'front' ? 'Regions at the front' : 'Regions at the back'}
      onKeyDown={onKeyDown}
    >
      {rail.map((id) => {
        const { recovery, strain } = day.regions[id];
        const rest = restOf(recovery);
        const change = planned?.regions[id];
        const hit = hits.includes(id);
        const value = lens === 'recovery' ? recovery : strain;
        const after = lens === 'recovery' ? change?.recovery_after : change?.strain_after;
        const say = (n: number) => `${percent(n)}%`;
        return (
          <ActionButton
            key={id}
            action={actions.region}
            arg={id}
            className={styles.region}
            tabIndex={id === stop ? 0 : -1}
            aria-pressed={id === selected}
            data-rest={rest}
            data-hit={hit || undefined}
            data-testid={`fitness-region-${id}`}
          >
            <span className={styles.name}>
              {rest === 'tired' ? <span aria-hidden="true">◆ </span> : null}
              {REGION_NAMES[id]}
            </span>
            <span className={styles.value}>
              <span className={styles.before}>{value === null ? '—' : say(value)}</span>
              {hit ? (
                <span className={styles.after}>
                  <span aria-hidden="true"> → </span>
                  <span className="sr-only"> after the plan </span>
                  {after == null ? '—' : say(after)}
                </span>
              ) : null}
            </span>
            <span className="sr-only">
              {lens} {value === null ? 'not known' : ''}, {REST_WORD[rest]}
              {hit ? ', in the plan' : ''}
            </span>
            <span
              className={styles.bar}
              data-known={value !== null}
              style={{ '--part': `${percent(value ?? 0)}%` } as CSSProperties}
              aria-hidden="true"
            />
          </ActionButton>
        );
      })}
    </div>
  );
}

/** The hero: the one-line answer, the body, and the names of its regions at both sides. */
export function BodyPanel({ fitness }: { fitness: Fitness }) {
  const { actions, clock, day, ledger, lens, planned, region, source } = fitness;
  const said = answer(fitness);
  const state = useMemo(() => bodyStateFrom(day, ledger, source, clock), [clock, day, ledger, source]);
  const { recovery, strain } = day.overall;
  const after = planned?.overall;
  const turn = (name: string, was: number | null, is: number | null | undefined) =>
    was === null || is == null ? null : `${name} ${percent(was)}% → ${percent(is)}%`;
  const turns = [turn('recovered', recovery, after?.recovery_after), turn('strain', strain, after?.strain_after)].filter(Boolean);
  return (
    <Panel
      hero
      title="Body"
      source={source}
      className={styles.panel}
      data-testid="fitness-map"
      actions={
        <span className={styles.lens}>
          <Segments
            ariaLabel="Number beside each name"
            options={LENSES}
            value={lens}
            onSelect={(next: Lens) => actions.lens.run(next)}
          />
        </span>
      }
    >
      <p className={styles.answer} data-tired={said.tired || undefined} role="status">
        <strong>
          {said.tired ? <span aria-hidden="true">◆ </span> : null}
          {said.head}
        </strong>
        <span>{said.more}</span>
        {turns.length ? <span>{`All regions after the plan: ${turns.join(', ')}`}</span> : null}
      </p>
      <div className={styles.stage}>
        <Rail side="front" fitness={fitness} />
        <div className={styles.slot} data-testid="fitness-hero">
          <BodyHero state={state} chosen={region} onChoose={(id) => actions.region.run(id)} />
        </div>
        <Rail side="back" fitness={fitness} />
      </div>
      <p className={styles.key}>
        {/* The body shows strain; only the marks that are on it now are named. */}
        {REGIONS.some((id) => (state.regions[id].strain ?? 0) > 0) ? (
          <span data-mark="loaded" style={swatch(BODY_COLORS.ember)}>orange: loaded</span>
        ) : null}
        {REGIONS.some((id) => state.regions[id].strain !== null) ? (
          <span data-mark="recovery" style={swatch(BODY_COLORS.resting)}>grey: recovery</span>
        ) : null}
        {REGIONS.some((id) => state.regions[id].injured) ? (
          <span data-mark="injured" style={swatch(BODY_COLORS.red)}>red: injured</span>
        ) : null}
        {lens === 'recovery' ? (
          <>
            <span data-mark="fresh">fresh, {percent(FRESH)}% or more</span>
            <span data-mark="resting">recovering</span>
            <span data-mark="tired">◆ tired, under {percent(TIRED)}%</span>
          </>
        ) : (
          <>
            <span data-mark="fresh">0% no load</span>
            <span data-mark="resting">50% a usual week</span>
            <span data-mark="full">100% double or more</span>
          </>
        )}
        {planned ? <span data-mark="hit">in the plan</span> : null}
        {REGIONS.some((id) => day.regions[id][lens] === null || state.regions[id].strain === null) ? (
          <span data-mark="unknown">slanted lines: not known</span>
        ) : null}
        <ActionButton action={actions.formula} className={styles.link}>
          Estimate, not medical advice: see the formula
        </ActionButton>
      </p>
    </Panel>
  );
}
