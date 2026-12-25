import { useMemo } from 'react';
import { Dial, Panel } from '../../../components/deck';
import { useCursor } from '../../../components/deck/cursor';
import { useWidth } from '../../../components/deck/hooks';
import { Meta, StateChip } from '../../../components/kit/kit';
import { cellOf, Recorder } from './Recorder';
import { MACHINE_INFO, type MachineId } from './systemData';
import {
  agoText,
  episodes,
  episodeText,
  MACHINE_RECORDS,
  momentWord,
  STEPS,
  verdictOf,
  type Gauge,
} from './systemSample';
import styles from './SystemHero.module.css';

/** Episodes in words. All of them are in the lanes. */
const SHOWN = 2;

/** The hero: is the machine sound? A word, three gauges, and the day that led to it. */
export function SystemHero({ machine, className }: { machine: MachineId; className?: string }) {
  const record = MACHINE_RECORDS[machine];
  const name = MACHINE_INFO[machine].label;
  const verdict = useMemo(() => verdictOf(record), [record]);
  const trouble = useMemo(() => episodes(record.lanes), [record]);

  const [ref, width] = useWidth<HTMLDivElement>(780);
  const size = cellOf(width);
  const { cell, field } = useCursor({
    label: `${name}, last 24 hours`,
    rows: 1,
    columns: STEPS,
    locate: (x) => ({ row: 0, column: Math.min(STEPS - 1, Math.max(0, Math.floor(x / size))) }),
    describe: ({ column }) => {
      const read = (gauge: Gauge) => {
        const value = gauge.values[column] ?? null;
        return value === null ? 'not known' : `${value}%`;
      };
      const states = record.lanes.map((lane) => `${lane.name} ${momentWord(lane.moments[column])}`);
      return `${agoText(column)}: load ${read(record.load)}, memory ${read(record.memory)}, disk ${read(record.disk)}. ${states.join(', ')}.`;
    },
  });
  const step = cell?.column ?? null;
  const at = step ?? STEPS - 1;

  const dial = (label: string, gauge: Gauge) => (
    <Dial
      label={label}
      value={gauge.values[at] ?? null}
      max={100}
      unit="%"
      usual={gauge.usual}
      // The verdict belongs to the newest reading. For an older one there is only the number.
      signal={step === null ? gauge.signal : undefined}
    />
  );

  return (
    <Panel hero id="system-recorder" className={className} title={`${name} · last 24 hours`} source={record.source}>
      <div className={styles.hero}>
        <div className={styles.answer} data-tone={verdict.signal.tone}>
          <p className={styles.word} data-testid="system-verdict">
            <span aria-hidden="true" />
            {verdict.signal.word}
          </p>
          <p className={styles.fact}>{verdict.fact}</p>
          <ul className={styles.trouble} aria-label="Trouble in the last 24 hours">
            {trouble.slice(0, SHOWN).map((episode) => (
              <li key={`${episode.lane.id}-${episode.from}`}>
                <StateChip tone={episode.to >= STEPS ? episode.tone : 'idle'}>{episode.to >= STEPS ? 'now' : 'over'}</StateChip>
                <span>{episodeText(episode)}</span>
              </li>
            ))}
            {trouble.length > SHOWN ? <li>{`${trouble.length - SHOWN} more in the lanes below`}</li> : null}
            {trouble.length ? null : <li>{verdict.signal.tone === 'idle' ? 'No history either' : 'No trouble in 24 hours'}</li>}
          </ul>
          <Meta className={styles.when}>
            {verdict.signal.tone === 'idle' ? null : step === null ? 'Dials show now' : `Dials show ${agoText(step)}`}
          </Meta>
        </div>
        <div className={styles.dials}>
          {dial('Disk', record.disk)}
          {dial('Memory', record.memory)}
          {dial('Load', record.load)}
        </div>
        <Recorder ref={ref} cell={size} record={record} trouble={trouble[0]} field={field} step={step} />
      </div>
    </Panel>
  );
}
