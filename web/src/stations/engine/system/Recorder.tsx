import { memo, type CSSProperties, type Ref } from 'react';
import type { DeckTone } from '../../../components/deck';
import type { useCursor } from '../../../components/deck/cursor';
import { StateChip } from '../../../components/kit/kit';
import {
  agoText,
  momentWord,
  STEPS,
  rangeText,
  type Episode,
  type Gauge,
  type MachineRecord,
  type Moment,
  type ServiceLane,
} from './systemSample';
import styles from './Recorder.module.css';

/** Hours back that get a line and a word on the axis. */
const HOURS = [24, 18, 12, 6] as const;
const PER_HOUR = 4;
const GAUGES = [
  { id: 'load', name: 'Load' },
  { id: 'memory', name: 'Memory' },
  { id: 'disk', name: 'Disk' },
] as const;
/** Name column, state column and the two gaps beside the graphic, as in the CSS. */
const SIDES = 104 + 96 + 16;

/** The width of one step: whole pixels, so that all lanes have the same rhythm. */
export const cellOf = (width: number) => Math.max(3, Math.floor((width - SIDES) / STEPS));

const ORDER = ['ok', 'run', 'idle', 'wait', 'fail'] as const satisfies readonly DeckTone[];
const FILL: Record<DeckTone, string | undefined> = {
  ok: styles.well,
  run: styles.work,
  wait: styles.wait,
  fail: styles.fail,
  idle: styles.rest,
};

/** Each state has its own shape, so a lane reads without colour: half, full, broken in two, solid, a line at the foot. */
function Mark({ moment, x, cell }: { moment: Moment; x: number; cell: number }) {
  const wide = cell - 1;
  if (moment === null) return <rect className={styles.gap} x={x + 1} width={Math.max(1, cell - 4)} y="80%" height="1" />;
  const fill = FILL[moment];
  if (moment === 'ok') return <rect className={fill} x={x} width={wide} y="62%" height="38%" />;
  if (moment === 'idle') return <rect className={fill} x={x} width={wide} y="94%" height="6%" />;
  if (moment === 'run') return <rect className={fill} x={x} width={wide} y="0" height="100%" />;
  if (moment === 'fail') return <rect className={fill} x={x} width={cell} y="0" height="100%" />;
  return (
    <>
      <rect className={fill} x={x} width={wide} y="0" height="26%" />
      <rect className={fill} x={x} width={wide} y="40%" height="60%" />
    </>
  );
}

const Lane = memo(function Lane({ moments, cell }: { moments: readonly Moment[]; cell: number }) {
  return (
    <svg className={styles.lane} width={cell * STEPS} height="100%" aria-hidden="true">
      {moments.map((moment, step) => (
        <Mark key={step} moment={moment} x={step * cell} cell={cell} />
      ))}
    </svg>
  );
});

/** One gauge over the day, 0 to 100 percent: load as bars, the others as a level with a bright edge. */
const Trace = memo(function Trace({ gauge, name, cell }: { gauge: Gauge; name: string; cell: number }) {
  const bars = name === 'load';
  return (
    <svg className={styles.trace} data-gauge={name} width={cell * STEPS} height="100%" aria-hidden="true">
      {gauge.usual ? (
        <rect
          className={styles.usual}
          width="100%"
          y={`${100 - gauge.usual[1]}%`}
          height={`${gauge.usual[1] - gauge.usual[0]}%`}
        />
      ) : null}
      {gauge.values.map((value, step) =>
        value === null ? (
          <rect key={step} className={styles.gap} x={step * cell + 1} width={Math.max(1, cell - 4)} y="50%" height="1" />
        ) : (
          <g key={step}>
            <rect className={styles.body} x={step * cell} width={bars ? cell - 1 : cell} y={`${100 - value}%`} height={`${value}%`} />
            <rect className={styles.edge} x={step * cell} width={bars ? cell - 1 : cell} y={`${100 - value}%`} height="2" transform={value < 4 ? 'translate(0 -2)' : undefined} />
          </g>
        ),
      )}
    </svg>
  );
});

/** What the marks mean: only those that this day has. */
const Legend = memo(function Legend({ lanes }: { lanes: readonly ServiceLane[] }) {
  const seen = new Set(lanes.flatMap((lane) => lane.moments));
  return (
    <div className={styles.legend} aria-hidden="true">
      <span>
        <i className={styles.band} />
        usual range
      </span>
      {([...ORDER, null] as Moment[])
        .filter((moment) => seen.has(moment))
        .map((moment) => (
          <span key={moment ?? 'none'}>
            <svg width="12" height="12">
              {moment === null ? (
                <>
                  <Mark moment={null} x={-1} cell={8} />
                  <Mark moment={null} x={6} cell={8} />
                </>
              ) : (
                <Mark moment={moment} x={0} cell={13} />
              )}
            </svg>
            {momentWord(moment)}
          </span>
        ))}
    </div>
  );
});

const LaneName = ({ lane, off }: { lane: ServiceLane; off: boolean }) => (
  <span className={styles.name} data-off={off || undefined} title={lane.name}>
    {lane.name}
  </span>
);

function LaneState({ moment }: { moment: Moment }) {
  // The kit's chip has no tone for work in progress, so that word takes the white-hot ink here.
  return (
    <span className={styles.state} data-run={moment === 'run' || undefined}>
      <StateChip tone={moment === 'run' ? 'ok' : (moment ?? 'idle')}>{momentWord(moment)}</StateChip>
    </span>
  );
}

/**
 * The last 24 hours of a machine on one time axis: its gauges over the state of every service,
 * so a cause stands right above its effect. One cursor reads the whole column.
 */
export function Recorder({
  ref,
  cell,
  record,
  known,
  trouble,
  field,
  step,
}: {
  ref: Ref<HTMLDivElement>;
  cell: number;
  record: MachineRecord;
  /** Something was read in the day. */
  known: boolean;
  trouble: Episode | undefined;
  /** What `useCursor` gives for the field. */
  field: ReturnType<typeof useCursor>['field'];
  /** The step under the cursor, or null when the newest reading is shown. */
  step: number | null;
}) {
  const at = step ?? STEPS - 1;
  return (
    <div
      ref={ref}
      className={styles.recorder}
      style={{
        '--graph': `${cell * STEPS}px`,
        gridTemplateRows: `16px minmax(40px, 5fr) minmax(32px, 4fr) minmax(24px, 2fr) repeat(${record.lanes.length}, var(--lane)) 16px`,
      } as CSSProperties}
    >
      {known ? <Legend lanes={record.lanes} /> : null}
      {GAUGES.map(({ id, name }, index) => (
        <div key={id} className={styles.row} style={{ '--row': index + 2 } as CSSProperties}>
          <span className={styles.name} data-top="">
            {name}
          </span>
          <div className={styles.level}>
            <Trace gauge={record[id]} name={id} cell={cell} />
          </div>
          <span className={styles.span}>{rangeText(record[id].values) ?? 'no reading'}</span>
        </div>
      ))}
      {record.lanes.map((lane, index) => {
        const moment = lane.moments[at] ?? null;
        const row = index + 2 + GAUGES.length;
        return (
          <div key={lane.id} className={styles.row} data-lane={lane.id} style={{ '--row': row } as CSSProperties}>
            <LaneName lane={lane} off={moment === 'wait' || moment === 'fail'} />
            <div className={styles.cell}>
              <Lane moments={lane.moments} cell={cell} />
            </div>
            <LaneState moment={moment} />
          </div>
        );
      })}

      <div className={styles.over} aria-hidden="true">
        {HOURS.map((hours) => {
          const x = (STEPS - hours * PER_HOUR) * cell;
          return (
            <span key={hours} className={styles.hour} style={{ left: x }}>
              <span>{`−${hours} h`}</span>
            </span>
          );
        })}
        {known ? null : (
          <span className={styles.blank}>
            <span>24 hours without a reading</span>
          </span>
        )}
        {trouble ? (
          <span
            className={styles.trouble}
            data-tone={trouble.tone}
            style={{ left: trouble.from * cell - 1, width: (trouble.to - trouble.from) * cell + 1 }}
          />
        ) : null}
        <span className={styles.now} data-known={known}>
          <span>now</span>
        </span>
        {step === null ? null : (
          <span className={styles.cursor} style={{ left: step * cell, width: cell - 1 }}>
            <span data-side={step > STEPS / 2 ? 'left' : 'right'}>{agoText(step)}</span>
          </span>
        )}
      </div>
      <div {...field} className={styles.field} data-testid="system-recorder" />
    </div>
  );
}
