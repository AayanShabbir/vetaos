import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { decimals, Panel, Tick } from '../../../components/deck';
import { Segments } from '../../../components/kit/kit';
import { FRESH, REST_WORD, restOf, TIRED } from '../fit/facts';
import { REGION_NAMES, REGIONS, type RegionId } from '../fit/regions';
import type { Fitness, Lens } from '../useFitness';
import { BodyPlate } from './BodyPlate';
import { RAILS, type Side } from './plate';
import styles from './Body.module.css';

const LENSES = [
  { value: 'recovery', label: 'Recovery' },
  { value: 'strain', label: 'Strain' },
] as const;

const percent = (value: number) => Math.round(value * 100);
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
    const hit = REGIONS.filter((id) => (planned.regions[id].added ?? 0) > 0);
    const both = hit.filter((id) => tired.includes(id));
    return {
      tired: both.length > 0,
      head: both.length
        ? `The plan hits ${both.length} tired ${both.length === 1 ? 'region' : 'regions'}`
        : `The plan hits ${hit.length} ${hit.length === 1 ? 'region' : 'regions'}`,
      more: (both.length ? list(both) : hit.length ? list(hit) : 'nothing in the table') + gap,
    };
  }
  if (unknown === REGIONS.length) {
    return { tired: false, head: 'Recovery is not known', more: source.state === 'unknown' ? 'Log a set to begin' : 'The log is younger than 14 days' };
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
        const hit = (change?.added ?? 0) > 0;
        const value = lens === 'recovery' ? recovery : strain;
        const after = lens === 'recovery' ? change?.recovery_after : change?.strain_after;
        const say = (n: number) => (lens === 'recovery' ? `${percent(n)}%` : decimals(2)(n));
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
              {hit && value !== null && after !== null && after !== undefined ? (
                <span className={styles.after}>
                  <span aria-hidden="true"> → </span>
                  <span className="sr-only"> after the plan </span>
                  {say(after)}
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

function Figure({ label, value, unit, note, format }: {
  label: string;
  value: number | null;
  unit?: string;
  note: string;
  format?: (value: number) => string;
}) {
  return (
    <div className={styles.figure}>
      <span className={styles.figureName}>{label}</span>
      <strong>
        <Tick value={value} unit={unit} format={format} />
      </strong>
      <span className={styles.figureNote}>{note}</span>
    </div>
  );
}

/** The hero: the body, the names of its regions at both sides, and the one-line answer above. */
export function BodyPanel({ fitness, children }: {
  fitness: Fitness;
  /** Stands in the slot instead of the flat plate. */
  children?: ReactNode;
}) {
  const { actions, day, lens, planned, region, source } = fitness;
  const said = answer(fitness);
  const { recovery, strain } = day.overall;
  const after = planned?.overall;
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
            ariaLabel="Colour the body by"
            options={LENSES}
            value={lens}
            onSelect={(next: Lens) => actions.lens.run(next)}
          />
        </span>
      }
    >
      <div className={styles.head}>
        <Figure
          label="Recovered"
          value={recovery === null ? null : percent(recovery)}
          unit="%"
          note={after?.recovery_after != null ? `after the plan ${percent(after.recovery_after)}%` : 'estimate, all regions'}
        />
        <p className={styles.answer} data-tired={said.tired || undefined} role="status">
          <strong>
            {said.tired ? <span aria-hidden="true">◆ </span> : null}
            {said.head}
          </strong>
          <span>{said.more}</span>
        </p>
        <Figure
          label="Strain"
          value={strain}
          format={decimals(2)}
          note={after?.strain_after != null ? `after the plan ${decimals(2)(after.strain_after)}` : 'a usual week is 0.50'}
        />
      </div>
      <div className={styles.stage}>
        <Rail side="front" fitness={fitness} />
        <div className={styles.slot} data-testid="fitness-hero">
          {children ?? (
            <BodyPlate
              day={day}
              planned={planned}
              selected={region}
              lens={lens}
              onSelect={(id) => actions.region.run(id)}
            />
          )}
        </div>
        <Rail side="back" fitness={fitness} />
      </div>
      <p className={styles.key}>
        {lens === 'recovery' ? (
          <>
            <span data-mark="fresh">fresh, {percent(FRESH)}% or more</span>
            <span data-mark="resting">recovering</span>
            <span data-mark="tired">◆ tired, under {percent(TIRED)}%</span>
          </>
        ) : (
          <>
            <span data-mark="fresh">0 no load</span>
            <span data-mark="resting">0.50 a usual week</span>
            <span data-mark="full">1 double or more</span>
          </>
        )}
        {planned ? <span data-mark="hit">in the plan</span> : null}
        {REGIONS.some((id) => day.regions[id][lens] === null) ? <span data-mark="unknown">not known</span> : null}
        <ActionButton action={actions.formula} className={styles.link}>
          Estimate, not medical advice: see the formula
        </ActionButton>
      </p>
    </Panel>
  );
}
