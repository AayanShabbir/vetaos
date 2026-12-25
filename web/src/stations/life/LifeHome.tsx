import { useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Panel, Spark, Tick, type Source } from '../../components/deck';
import { Btn, StateChip } from '../../components/kit/kit';
import { useDomains } from '../../data/domainsStore';
import { useLedger } from '../../ledger/ledgerStore';
import { useStation } from '../../shell';
import { onLifeListKey, type LifeActions } from './LifeChrome';
import { LifeInspector } from './LifeInspector';
import { LifeTodayList, LifeTodayStrip } from './LifeTodayPane';
import { BodyHero } from '../fitness/body/BodyHero';
import { RAILS, type Side } from '../fitness/body/rails';
import { REGION_NAMES, REGIONS, type RegionId } from '../fitness/fit/regions';
import {
  BODY_READY,
  bodyVerdict,
  readLifeBody,
  type LifeBodyModel,
  type LifeBodyRegion,
} from './lifeBody';
import { buildLifeStations, SAMPLE, summarizeSchoolHome } from './lifeHomeModel';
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

const stateOf = (region: LifeBodyRegion) =>
  region.recovered === null ? 'unread' : region.recovered < BODY_READY ? 'spare' : 'ready';

/** Fourteen days as bars, one shape for the days it is ready and one for the low ones. No reading is a dot. */
function History({ region }: { region: LifeBodyRegion }) {
  let ready = '';
  let low = '';
  region.history.forEach((value, index) => {
    if (value === null) ready += `M${index * 8} 22h2v2h-2z`;
    else if (value < BODY_READY) low += `M${index * 8} 24h6v${-value * 0.24}h-6z`;
    else ready += `M${index * 8} 24h6v${-value * 0.24}h-6z`;
  });
  return (
    <svg
      className={styles.history}
      viewBox="0 0 110 24"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={ready} />
      {low ? <path data-low d={low} /> : null}
    </svg>
  );
}

const sayPart = (part: number | null) => (part === null ? 'not known' : `${part}%`);
const sayRest = (days: number | null) =>
  days === null ? 'Rest not known' : days < 1 ? 'Trained today' : `${days} ${days === 1 ? 'day' : 'days'} rest`;

/** One side of names. The bar is what is recovered; the strain of the week stands under it. */
function Rail({
  side,
  regions,
  chosen,
  chooseAction,
}: {
  side: Side;
  regions: readonly LifeBodyRegion[];
  chosen: string;
  chooseAction: NamedAction;
}) {
  return (
    <div
      className={styles.rail}
      data-side={side}
      style={{ gridTemplateRows: `repeat(${RAILS[side].length}, minmax(0, 1fr))` }}
      role="group"
      aria-label={side === 'front' ? 'Regions at the front' : 'Regions at the back'}
    >
      {RAILS[side].map((id) => {
        const item = regions.find((region) => region.id === id)!;
        const state = stateOf(item);
        return (
          <Btn
            key={id}
            action={chooseAction}
            arg={id}
            className={styles.region}
            data-testid={`life-region-${id}`}
            data-state={state}
            aria-pressed={id === chosen}
          >
            <span className={styles.regionName}>
              {state === 'spare' ? (
                <span className={styles.spare} aria-hidden="true">
                  ◆{' '}
                </span>
              ) : null}
              {item.label}
              {state === 'spare' ? <span className="sr-only">, spare it</span> : null}
            </span>
            <span className={styles.regionValue}>
              <span className="sr-only">recovered </span>
              {sayPart(item.recovered)}
            </span>
            <span className={styles.bar} data-known={item.recovered !== null} aria-hidden="true">
              {item.recovered === null ? null : (
                <span style={{ clipPath: `inset(0 ${100 - item.recovered}% 0 0)` }} />
              )}
            </span>
            <History region={item} />
            <span className={styles.regionStrain}>strain {sayPart(item.strain)}</span>
          </Btn>
        );
      })}
    </div>
  );
}

/** The hero of Life: what the body can take today, on the body itself. */
export function LifeBody({
  body,
  chosen,
  chooseAction,
}: {
  body: LifeBodyModel;
  chosen: RegionId;
  chooseAction: NamedAction;
}) {
  const { regions } = body;
  const verdict = bodyVerdict(body);
  const region = regions.find((item) => item.id === chosen)!;
  const state = stateOf(region);
  return (
    <Panel hero title="Body" source={body.source} className={styles.body}>
      <div className={styles.headline}>
        <p data-testid="life-body-verdict">{verdict.headline}</p>
        <span className={styles.low}>
          {verdict.read
            ? `${verdict.read} of ${regions.length} regions known · recovered beside each name`
            : (body.source.reason ?? 'The log is younger than 14 days')}
        </span>
      </div>

      <div className={styles.model}>
        <Rail side="front" regions={regions} chosen={chosen} chooseAction={chooseAction} />
        <div className={styles.slot} data-testid="life-hero" data-region={region.id}>
          <BodyHero
            state={body.state}
            rails={RAILS}
            chosen={region.id}
            onChoose={(id) => chooseAction.run(id)}
          />
        </div>
        <Rail side="back" regions={regions} chosen={chosen} chooseAction={chooseAction} />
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
          <StateChip tone={state === 'spare' ? 'wait' : state === 'ready' ? 'ok' : 'idle'}>
            {state === 'spare' ? 'Spare it' : state === 'ready' ? 'Can train' : 'Not known'}
          </StateChip>
          <span>{`Strain ${sayPart(region.strain)} · ${sayRest(region.restDays)}`}</span>
          <span className={styles.low}>{region.last ?? 'No lift in the log'}</span>
        </div>
        <div className={styles.trend}>
          <Spark
            label={`${region.label}, recovered, 14 days`}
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
  // The model changes with the hours, so once a minute is often enough.
  const minute = Math.floor(now.getTime() / 60_000);
  const body = useMemo(() => readLifeBody(minute * 60_000), [minute]);
  const [picked, setPicked] = useState<RegionId | null>(null);
  const chosen = picked ?? bodyVerdict(body).spare?.id ?? REGIONS[0]!;
  const chooseAction = useMemo<NamedAction>(
    () => ({
      name: 'life.bodyRegion',
      label: (id) => `Show ${REGION_NAMES[id as RegionId]?.toLowerCase() ?? 'this region'}`,
      blocked: (id) => (Object.hasOwn(REGION_NAMES, id) ? null : 'There is no such region'),
      run: (id) => setPicked(id as RegionId),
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
        <LifeBody body={body} chosen={chosen} chooseAction={chooseAction} />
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
