import { useMemo, useState } from 'react';
import { Panel, Waterfall, type Source, type WaterfallLane } from '../../../components/deck';
import { Btn } from '../../../components/kit/kit';
import type { StreamActions } from './EngineStreamView';
import { TITLE, useSize } from './StreamHero';
import styles from './Stream.module.css';

const HOUR = 3_600_000;
const STEP = 60_000;
/** What the waterfall takes besides its two lanes: the gaps, the axis and the key. */
const BELOW = 60;

/** The two places a line can come from. A bare lane has no reading. A ledger that was read and holds no run is a true 0. */
const lanesFor = (to: number, known: boolean): WaterfallLane[] => [
  { id: 'agents', label: 'Agent lines', readings: [] },
  {
    id: 'ledger',
    label: 'Engine ledger',
    readings: known ? Array.from({ length: HOUR / STEP }, (_, index) => ({ t: to - HOUR + index * STEP, value: 0 })) : [],
  },
];

/** The whole screen when there is no line: which source is silent, why, and what can be done about it. */
export function StreamNothing({ source, actions }: { source: Source; actions: StreamActions }) {
  const unknown = source.state === 'unknown';
  // It stands still: with no reading there is nothing to move for.
  const [to] = useState(() => Math.ceil(Date.now() / STEP) * STEP);
  const lanes = useMemo(() => lanesFor(to, !unknown), [to, unknown]);
  const [sizeRef, { height }] = useSize();
  const lane = Math.max(128, Math.floor((height - BELOW) / 2));
  return (
    <Panel hero title={TITLE} source={source} className={styles.nothing} data-testid="stream-hero">
      <p className={styles.nothingTitle}>{unknown ? 'No lines are known' : 'The ledger was read and holds no run'}</p>
      <div className={styles.nothingStage}>
        <div ref={sizeRef} className={styles.nothingField}>
          <Waterfall label={TITLE} lanes={lanes} from={to - HOUR} to={to} step={STEP} unit="lines" laneHeight={lane} />
        </div>
        <ul className={styles.sources} style={{ gridAutoRows: lane }}>
          <li>
            <strong>Nothing sends them yet</strong>
            <span>What agents say and do, line by line, has no source. The sample shows this screen with a made-up session.</span>
            <Btn action={actions.feed} arg="sample">
              Look at the sample
            </Btn>
          </li>
          <li>
            <strong>{unknown ? 'Not read' : 'Read, and empty'}</strong>
            <span>
              {unknown
                ? 'It knows when a run started and how it ended. Those lines come here as soon as it can be read.'
                : 'The first run that starts will be the first line here.'}
            </span>
            <Btn action={actions.readAgain} data-testid="stream-read-again">
              Read again
            </Btn>
          </li>
        </ul>
      </div>
    </Panel>
  );
}
