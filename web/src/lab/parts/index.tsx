import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BigNumber,
  Dial,
  Heatgrid,
  Ladder,
  Panel,
  Radial,
  Spark,
  Strip,
  Tick,
  Truth,
  Waterfall,
  Wire,
  type Source,
  type WireHandle,
} from '../../components/deck';
import { Btn, Meta, Segments } from '../../components/kit/kit';
import { useWide } from '../../stations/engine/shared/useWide';
import {
  crew,
  END,
  makeSamples,
  makeSets,
  sourceFor,
  START,
  STATES,
  STEP,
  type LabState,
} from './samples';
import styles from './Parts.module.css';

const OPTIONS = [
  { value: 'live', label: 'Live' },
  { value: 'fault', label: 'Live with faults' },
  { value: 'stale', label: 'Stale' },
  { value: 'sample', label: 'Sample' },
  { value: 'unknown', label: 'Unknown' },
] as const;

const WIDTHS = [
  { name: '160 px', className: styles.small },
  { name: '360 px', className: styles.medium },
  { name: 'full width', className: styles.full },
];

const nothing = () => {};

/** The wheel inside a panel, always open, so that it can be looked at. */
function WheelBox({
  items,
  tall,
}: {
  items: Parameters<typeof Radial>[0]['items'];
  tall?: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [box, setBox] = useState({ x: 0, y: 0 });
  const ref = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const read = () => setBox({ x: element.clientWidth / 2, y: element.clientHeight / 2 });
    read();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div ref={ref} className={styles.wheel} data-tall={tall}>
        <Radial
          within="parent"
          autoFocus={false}
          at={box}
          items={items}
          label="Actions for this run"
          onPick={setPicked}
          onClose={nothing}
        />
      </div>
      <Meta>{picked ? `pressed: ${picked}` : 'nothing pressed yet'}</Meta>
    </>
  );
}

export default function PartsPage() {
  const [query, setQuery] = useSearchParams();
  const asked = query.get('state');
  const state: LabState = STATES.find((name) => name === asked) ?? 'live';
  const wide = useWide();
  const [turn, setTurn] = useState(0);
  const [pointed, setPointed] = useState(false);
  const [wheel, setWheel] = useState<{ x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [opened, setOpened] = useState(() => Date.now());

  const sets = useMemo(() => makeSets(state), [state]);
  const data = useMemo(() => makeSamples(state, turn, sets), [state, turn, sets]);
  const source = useMemo(() => sourceFor(state, opened), [state, opened]);
  // In the fault state one read failed, so its panel does not know its number any more.
  const broken: Source =
    state === 'fault' ? { state: 'unknown', asOf: null, reason: 'the last read failed' } : source;

  const wires = useRef(new Set<WireHandle>());
  const holdWire = useCallback((handle: WireHandle | null) => {
    if (!handle) return;
    const held = wires.current;
    held.add(handle);
    return () => {
      held.delete(handle);
    };
  }, []);
  const send = () => {
    for (const wire of wires.current) {
      for (const edge of ['planner-builder', 'builder-reviewer', 'reviewer-release gate'])
        wire.pulse(edge);
    }
  };

  useEffect(() => {
    document.title = 'Graphic parts · VetaOS';
  }, []);

  const load = <Dial label="Load" max={100} unit="%" {...data.load} />;
  const queue = <BigNumber label="Queue" unit="tasks" {...data.queue} />;
  const spend = <BigNumber label="Tokens" unit="k" {...data.spend} />;
  const latency = (
    <Spark label="Reply" values={data.latency} usual={data.usual} unit="ms" over="6 h" />
  );
  const strip = <Strip label="Runner" moments={data.strip} />;
  const ladder = (
    <Ladder label="Runs by agent" rows={data.ladder} max={100} names={['this week', 'last week']} />
  );
  const waterfall = (laneHeight?: number) => (
    <Waterfall
      laneHeight={laneHeight}
      label="Calls by agent"
      lanes={data.lanes}
      from={START}
      to={END}
      step={STEP}
      max={48}
      unit="calls"
      timeZone="UTC"
    />
  );
  const calendar = (
    <Heatgrid kind="calendar" label="Tasks closed by day" days={data.days} max={24} unit="tasks" />
  );
  const matrix = (
    <Heatgrid kind="matrix" label="Runs by day and hour" {...data.hours} max={36} unit="runs" />
  );
  const wire = (
    <Wire
      ref={holdWire}
      label="Agents and hand-overs"
      nodes={data.nodes}
      edges={data.edges}
      picked={picked}
      onPick={setPicked}
    />
  );

  const rows: Array<{ name: string; source?: Source; part: (index: number) => ReactNode }> = [
    { name: 'Waterfall', part: () => waterfall() },
    { name: 'Wire', part: () => wire },
    {
      name: 'Wire, 16 nodes',
      part: () => <Wire label="A larger crew" nodes={crew.nodes} edges={crew.edges} />,
    },
    { name: 'Heatgrid, calendar', part: () => calendar },
    { name: 'Heatgrid, matrix', part: () => matrix },
    { name: 'Ladder', part: () => ladder },
    { name: 'Dial', part: () => load },
    { name: 'Radial', part: () => <WheelBox items={data.actions} /> },
    { name: 'Spark', part: () => latency },
    { name: 'Strip', part: () => strip },
    { name: 'BigNumber', part: () => queue },
    {
      name: 'Tick',
      source: broken,
      part: () => (
        <p className={styles.line}>
          <Meta>tokens</Meta>
          <Tick label="tokens" value={data.spend.value} unit="k" />
        </p>
      ),
    },
    {
      name: 'Truth',
      part: () => (
        <div className={styles.truths}>
          {(['live', 'stale', 'sample', 'unknown'] as const).map((name) => (
            <Truth key={name} source={sourceFor(name, opened)} />
          ))}
        </div>
      ),
    },
  ];

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <h1>Graphic parts</h1>
        <Meta>Example data. The badges show how each state looks.</Meta>
        <div className={styles.controls}>
          <Segments
            ariaLabel="State of the data"
            options={OPTIONS}
            value={state}
            onSelect={(next) => {
              setOpened(Date.now());
              setQuery({ state: next }, { replace: true });
            }}
          />
          <Btn
            onClick={() => {
              setTurn((old) => old + 1);
              setOpened(Date.now());
            }}
          >
            Next reading
          </Btn>
          <Btn onClick={send}>Send packets</Btn>
          <Btn
            aria-pressed={pointed}
            variant={pointed ? 'chosen' : 'outline'}
            onClick={() => setPointed((on) => !on)}
          >
            Veta points
          </Btn>
          <Btn
            aria-haspopup="menu"
            aria-expanded={wheel !== null}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setWheel({ x: box.left + box.width / 2, y: box.bottom + 160 });
            }}
          >
            Open wheel
          </Btn>
        </div>
      </header>

      <section className={styles.bench} aria-label="All parts together">
        <div className={styles.narrow}>
          <Panel title="Queue" source={source}>
            {queue}
          </Panel>
          <Panel title="Load" source={source}>
            {load}
          </Panel>
          <Panel title="Tokens" source={broken}>
            {spend}
          </Panel>
          <Panel title="Reply" source={source}>
            {latency}
          </Panel>
          <Panel title="Runner" source={source}>
            {strip}
          </Panel>
        </div>
        <div className={styles.middle}>
          <Panel title="Calls by agent" source={source} hero className={styles.hero}>
            {waterfall(wide ? 28 : 16)}
          </Panel>
          <Panel title="Agents and hand-overs" source={source} pointed={pointed}>
            {wire}
          </Panel>
          <Panel title="Tasks closed by day" source={source}>
            {calendar}
          </Panel>
        </div>
        <div className={styles.side}>
          <Panel title="Run 12" source={source}>
            <WheelBox items={data.actions} tall />
          </Panel>
          <Panel title="Runs by agent" source={source}>
            {ladder}
          </Panel>
          <Panel title="Runs by day and hour" source={source}>
            {matrix}
          </Panel>
        </div>
      </section>

      <section className={styles.rows} aria-label="Each part at three widths">
        {rows.map((row) => (
          <div key={row.name} className={styles.row}>
            {WIDTHS.map((width, index) => (
              <Panel
                key={width.name}
                title={index ? `${row.name}, ${width.name}` : row.name}
                aria-label={`${row.name}, ${width.name}`}
                headingLevel={3}
                source={row.source ?? source}
                className={width.className}
              >
                {row.part(index)}
              </Panel>
            ))}
          </div>
        ))}
      </section>

      {wheel ? (
        <Radial
          at={wheel}
          items={data.actions}
          label="Actions for this run"
          onPick={() => setWheel(null)}
          onClose={() => setWheel(null)}
        />
      ) : null}
    </main>
  );
}
