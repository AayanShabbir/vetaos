import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { decimals, Panel, Spark, Tick, type Source } from '../../components/deck';
import { Btn, StateChip } from '../../components/kit/kit';
import { LIFE_BODY_REGIONS, type LifeBodyRegion } from '../../data/life';
import { useDomains } from '../../data/domainsStore';
import { useLedger } from '../../ledger/ledgerStore';
import { useStation } from '../../shell';
import { onLifeListKey, type LifeActions } from './LifeChrome';
import { LifeInspector } from './LifeInspector';
import { LifeTodayList, LifeTodayStrip } from './LifeTodayPane';
import {
  BODY_READY,
  bodySource,
  bodyVerdict,
  buildLifeStations,
  SAMPLE,
  summarizeSchoolHome,
} from './lifeHomeModel';
import styles from './LifeHome.module.css';

/** The five other stations in one line each. */
export function LifeStations({ now }: { now: Date }) {
  const { schoolDueItems } = useDomains();
  const { ledgerReadStatus, ledgerResult } = useLedger();
  const { selectStation } = useStation();
  const stations = buildLifeStations({
    school: summarizeSchoolHome(schoolDueItems, now),
    ledgerStatus: ledgerReadStatus,
    ledgerResult,
    now,
  });
  // Each row says its own state. The panel is a sample while the rows around Engine are.
  const read = ledgerResult?.state === 'live' || ledgerResult?.state === 'cached';
  const source: Source = read ? { ...SAMPLE, reason: 'Engine is read from its ledger' } : SAMPLE;
  return (
    <Panel title="Stations" source={source} className={styles.stations}>
      <div className={styles.stationList}>
        {stations.map((station) => (
          <button
            key={station.id}
            type="button"
            className={styles.station}
            title={station.meta}
            data-life-station={station.id}
            data-life-id={`home-station-${station.id}`}
            data-testid={`life-home-station-${station.id}`}
            onClick={() =>
              selectStation(station.id, station.id === 'engine' ? { subTab: 'orbital' } : undefined)
            }
          >
            <span className={styles.stationLabel} data-life-station-label>
              {station.label}
            </span>
            <span className={styles.stationShort} aria-hidden="true">
              {station.short}
            </span>
            <span className="sr-only">{station.meta}</span>
            <span className={styles.stationRight}>{station.right}</span>
          </button>
        ))}
      </div>
    </Panel>
  );
}

const FIGURE_WIDTH = 44;
const STEP = 1.2;

type Knot = readonly [y: number, value: number];

function along(knots: readonly Knot[], y: number): number {
  const next = knots.findIndex(([at]) => at >= y);
  if (next <= 0) return next === 0 ? knots[0]![1] : knots[knots.length - 1]![1];
  const [y0, v0] = knots[next - 1]!;
  const [y1, v1] = knots[next]!;
  const t = (y - y0) / (y1 - y0);
  return v0 + (v1 - v0) * t * t * (3 - 2 * t);
}

const TORSO: readonly Knot[] = [
  [13, 2.2],
  [15.5, 2.5],
  [17, 5.5],
  [19, 9.6],
  [21, 11],
  [26, 10.4],
  [33, 8.6],
  [39, 7.8],
  [45, 8.8],
  [51, 9.8],
  [54, 9.7],
];
const ARM_AT: readonly Knot[] = [
  [19, 11.4],
  [26, 12.7],
  [36, 14],
  [46, 15.6],
  [55, 16.6],
];
const ARM_HALF: readonly Knot[] = [
  [19, 1.6],
  [22, 2.3],
  [30, 2.1],
  [36, 1.7],
  [40, 1.9],
  [48, 1.2],
  [52, 1.7],
  [55, 1],
];
const LEG_AT: readonly Knot[] = [
  [54, 5],
  [72, 4.7],
  [94, 4.9],
  [99, 5.8],
];
const LEG_HALF: readonly Knot[] = [
  [54, 4.6],
  [62, 4.1],
  [72, 2.7],
  [79, 3],
  [88, 1.8],
  [94, 1.5],
  [97, 2.2],
  [99, 3],
];
/** Where each region ends on the torso and the legs. The arms are a region of their own. */
const BANDS: readonly [until: number, region: string][] = [
  [13, 'head'],
  [17, 'neck'],
  [23, 'shoulders'],
  [31, 'chest'],
  [43, 'core'],
  [49, 'lower-back'],
  [56, 'hips'],
  [75, 'thighs'],
  [93, 'calves'],
  [100, 'feet'],
];

/** An outline of lines, one set for each region, and how wide the figure is at each height. */
function outline() {
  const paths: Record<string, string> = {};
  const middle = FIGURE_WIDTH / 2;
  const line = (region: string, y: number, from: number, to: number) => {
    const at = y.toFixed(2);
    const dash = (a: number, b: number) =>
      `M${(middle + a).toFixed(2)} ${at}H${(middle + b).toFixed(2)}`;
    paths[region] =
      (paths[region] ?? '') + (from < 0 ? dash(from, to) : dash(-to, -from) + dash(from, to));
  };
  for (let y = 1.4; y < 99.5; y += STEP) {
    const region = BANDS.find(([until]) => y < until)![1];
    if (y < 13) {
      const half = 4 * Math.sqrt(Math.max(0, 1 - ((y - 7) / 6.2) ** 2));
      line(region, y, -half, half);
    } else if (y < 54) {
      const half = along(TORSO, y);
      line(region, y, -half, half);
    } else {
      const at = along(LEG_AT, y);
      const half = along(LEG_HALF, y);
      line(region, y, Math.max(0.4, at - half), at + half);
    }
    if (y >= 19 && y < 55) {
      const at = along(ARM_AT, y);
      const half = along(ARM_HALF, y);
      line(y < 23 ? 'shoulders' : 'arms', y, at - half, at + half);
    }
  }
  return paths;
}
const OUTLINE = outline();

const reachAt = (region: LifeBodyRegion): number => {
  if (region.id === 'arms') return along(ARM_AT, region.level) + along(ARM_HALF, region.level);
  return region.level < 54
    ? along(TORSO, region.level)
    : along(LEG_AT, region.level) + along(LEG_HALF, region.level);
};

const stateOf = (region: LifeBodyRegion) =>
  region.recovered === null ? 'unread' : region.recovered < BODY_READY ? 'spare' : 'ready';

/** From the middle of a row in the rail to the height of its region on the figure. */
function Leaders({
  side,
  regions,
  chosen,
}: {
  side: 'left' | 'right';
  regions: readonly LifeBodyRegion[];
  chosen: string;
}) {
  const x = (part: number) => (side === 'left' ? part : 100 - part);
  return (
    <svg
      className={styles.leaders}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {regions.map((region, index) => {
        const row = ((index + 0.5) / regions.length) * 100;
        return (
          <path
            key={region.id}
            data-on={region.id === chosen || undefined}
            d={`M${x(0)} ${row}H${x(18)}L${x(82)} ${region.level}H${x(100)}`}
          />
        );
      })}
    </svg>
  );
}

/** What stands in the slot until the body model is connected: a still outline that shows the chosen region. */
function QuietBody({
  regions,
  chosen,
  onChoose,
}: {
  regions: readonly LifeBodyRegion[];
  chosen: string;
  onChoose: (id: string) => void;
}) {
  const middle = FIGURE_WIDTH / 2;
  const ordered = [...regions].sort((a, b) => Number(a.id === chosen) - Number(b.id === chosen));
  return (
    <div className={styles.quiet} aria-hidden="true">
      <Leaders side="left" regions={regions} chosen={chosen} />
      <svg className={styles.figure} viewBox={`0 0 ${FIGURE_WIDTH} 100`}>
        <path className={styles.axis} d={`M${middle} 0V1M${middle} 99.4V100`} />
        <path
          className={styles.slice}
          data-state="plain"
          d={(OUTLINE.head ?? '') + (OUTLINE.feet ?? '')}
        />
        {ordered.map((region) => {
          const reach = reachAt(region);
          return (
            <g
              key={region.id}
              data-state={stateOf(region)}
              data-on={region.id === chosen || undefined}
              onClick={() => onChoose(region.id)}
            >
              <path
                className={styles.reach}
                d={`M0 ${region.level}H${(middle - reach - 0.6).toFixed(2)}M${(middle + reach + 0.6).toFixed(2)} ${region.level}H${FIGURE_WIDTH}`}
              />
              <path className={styles.slice} d={OUTLINE[region.id]} />
            </g>
          );
        })}
      </svg>
      <Leaders side="right" regions={regions} chosen={chosen} />
    </div>
  );
}

/** Fourteen days as bars. A day without a reading is a dot on the line. */
function History({ region }: { region: LifeBodyRegion }) {
  return (
    <svg
      className={styles.history}
      viewBox="0 0 110 24"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {region.history.map((value, index) =>
        value === null ? (
          <rect
            key={index}
            className={styles.historyGap}
            x={index * 8}
            y="22"
            width="2"
            height="2"
          />
        ) : (
          <rect
            key={index}
            data-low={value < BODY_READY || undefined}
            x={index * 8}
            y={24 - value * 0.24}
            width="6"
            height={value * 0.24}
          />
        ),
      )}
    </svg>
  );
}

const one = decimals(1);
const Bar = ({ part }: { part: number | null }) => (
  <span className={styles.bar} data-known={part !== null} aria-hidden="true">
    {part === null ? null : <span style={{ clipPath: `inset(0 ${100 - part}% 0 0)` }} />}
  </span>
);

/**
 * The hero of Life: what the body can take today. The figure in the middle is a slot. Pass the body
 * model as `children` and it takes the whole slot in place of the quiet outline.
 */
export function LifeBody({
  regions = LIFE_BODY_REGIONS,
  chosen,
  chooseAction,
  children,
}: {
  regions?: readonly LifeBodyRegion[];
  chosen: string;
  chooseAction: NamedAction;
  children?: ReactNode;
}) {
  const verdict = bodyVerdict(regions);
  const region = regions.find((item) => item.id === chosen) ?? regions[0]!;
  const rows = { gridTemplateRows: `repeat(${regions.length}, minmax(0, 1fr))` };
  return (
    <Panel hero title="Body" source={bodySource(regions)} className={styles.body}>
      <div className={styles.verdict}>
        <div className={styles.total}>
          <span className={styles.low}>Recovered</span>
          <span className={styles.big}>
            <Tick value={verdict.recovered} unit="%" label="Recovered, all regions" />
          </span>
        </div>
        <div className={styles.headline}>
          <p data-testid="life-body-verdict">{verdict.headline}</p>
          <span
            className={styles.low}
          >{`${verdict.read} of ${regions.length} regions read${children ? '' : ' · still outline, no body model yet'}`}</span>
        </div>
        <div className={styles.total}>
          <span className={styles.low}>Strain, 7 days</span>
          <span className={styles.big}>
            <Tick value={verdict.strain} format={one} label="Strain, all regions" />
            {verdict.strain === null ? null : <span className={styles.of}> of 10</span>}
          </span>
        </div>
      </div>

      <div className={styles.model}>
        <div className={styles.rail} style={rows} role="group" aria-label="Regions, recovered">
          {regions.map((item) => (
            <Btn
              key={item.id}
              action={chooseAction}
              arg={item.id}
              className={styles.region}
              data-testid={`life-region-${item.id}`}
              data-state={stateOf(item)}
              aria-pressed={item.id === region.id}
            >
              <span className={styles.regionName}>
                {stateOf(item) === 'spare' ? (
                  <span className={styles.spare} aria-hidden="true">
                    ◆{' '}
                  </span>
                ) : null}
                {item.label}
                {stateOf(item) === 'spare' ? <span className="sr-only">, spare it</span> : null}
              </span>
              <History region={item} />
              <span className={styles.regionValue}>
                {item.recovered === null ? 'not read' : `${item.recovered}%`}
              </span>
              <Bar part={item.recovered} />
            </Btn>
          ))}
        </div>
        <div className={styles.slot} data-testid="life-hero" data-region={region.id}>
          {children ?? (
            <QuietBody
              regions={regions}
              chosen={region.id}
              onChoose={(id) => chooseAction.run(id)}
            />
          )}
        </div>
        <div className={`${styles.rail} ${styles.strain}`} style={rows}>
          {regions.map((item) => (
            <div
              key={item.id}
              className={styles.region}
              data-on={item.id === region.id || undefined}
            >
              <span className={styles.regionValue}>
                {item.strain === null ? 'not read' : one(item.strain)}
              </span>
              <span className={styles.lastLoad}>{item.last}</span>
              <span className={styles.regionName}>
                {item.restDays === null ? '' : `${item.restDays} d rest`}
              </span>
              <Bar part={item.strain === null ? null : item.strain * 10} />
            </div>
          ))}
        </div>
      </div>

      <div className={styles.chosen} aria-live="polite" data-testid="life-body-chosen">
        <div className={styles.chosenName}>
          <span className={styles.low}>Chosen</span>
          <strong>{region.label}</strong>
        </div>
        <span className={styles.big}>
          <Tick value={region.recovered} unit="%" label={`${region.label}, recovered`} />
        </span>
        <div className={styles.facts}>
          <StateChip
            tone={
              stateOf(region) === 'spare' ? 'wait' : stateOf(region) === 'ready' ? 'ok' : 'idle'
            }
          >
            {stateOf(region) === 'spare'
              ? 'Spare it'
              : stateOf(region) === 'ready'
                ? 'Can train'
                : 'Not read'}
          </StateChip>
          <span>
            {region.restDays === null
              ? 'Rest not known'
              : `${region.restDays} ${region.restDays === 1 ? 'day' : 'days'} rest`}
          </span>
          <span className={styles.low}>{region.last}</span>
        </div>
        <div className={styles.trend}>
          <Spark
            label={`${region.label}, 14 days`}
            values={region.history}
            unit="%"
            height={32}
            usual={[BODY_READY, 100]}
          />
        </div>
      </div>
    </Panel>
  );
}

/** Today: what to do now, what the body can take, and what the day holds. */
export function LifeHome({ now, actions }: { now: Date; actions: LifeActions }) {
  const [chosen, setChosen] = useState(
    () => bodyVerdict(LIFE_BODY_REGIONS).spare?.id ?? LIFE_BODY_REGIONS[0]!.id,
  );
  const chooseAction = useMemo<NamedAction>(
    () => ({
      name: 'life.bodyRegion',
      label: (id) =>
        `Show ${LIFE_BODY_REGIONS.find((item) => item.id === id)?.label.toLowerCase() ?? 'this region'}`,
      blocked: (id) =>
        LIFE_BODY_REGIONS.some((item) => item.id === id) ? null : 'There is no such region',
      run: setChosen,
    }),
    [],
  );
  useEffect(() => registerActions([chooseAction]), [chooseAction]);

  return (
    <section
      id="life-list"
      className={`${styles.home} life-grid`}
      data-testid="life-home"
      data-life-pane="today"
      tabIndex={0}
      aria-label="Life, today"
    >
      <h1 className="sr-only">Life</h1>
      <div className={styles.list} onKeyDown={onLifeListKey}>
        <LifeTodayList now={now} actions={actions} />
        <LifeBody chosen={chosen} chooseAction={chooseAction} />
      </div>
      <LifeStations now={now} />
      <LifeInspector now={now} pane="today" actions={actions} className={styles.veta} />
      <div
        id="life-strip"
        className={styles.strip}
        role="region"
        aria-label="Activity and stocks"
        tabIndex={0}
      >
        <LifeTodayStrip />
      </div>
    </section>
  );
}
