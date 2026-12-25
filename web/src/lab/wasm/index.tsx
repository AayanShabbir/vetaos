import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { decimals, NOT_KNOWN, Panel, Waterfall, whole, type Source } from '../../components/deck';
import { Btn, DataTable, Meta, Segments, StateChip, type Column } from '../../components/kit/kit';
import { publicUrl } from '../../publicPath';
import { useWide } from '../../stations/engine/shared/useWide';
import { createClient } from '../../wasm';
import { measure, NOTHING, type Report, type Step, type Timed } from './measure';
import { callsFor, MANY, type LabCall, type SampleKind } from './samples';
import { lines } from './text';
import styles from './WasmLab.module.css';

const STATES = [
  { value: 'full', label: 'Full input' },
  { value: 'gaps', label: 'Parts unknown' },
  { value: 'refused', label: 'Refused input' },
  { value: 'missing', label: 'No module' },
] as const;
type LabState = (typeof STATES)[number]['value'];

const SAMPLE: Source = { state: 'sample', asOf: null };
const oneDecimal = decimals(1);
const ms = (value: number | null | undefined) =>
  value === null || value === undefined ? NOT_KNOWN : value < 0.1 ? 'under 0.1' : oneDecimal(value);

const STEP_COLUMNS: Column<Step>[] = [
  {
    key: 'name',
    label: 'Step',
    render: (step) => <span className={styles.wrap}>{step.name}</span>,
  },
  {
    key: 'rust',
    label: 'In Rust, ms',
    render: (step) => <Figure text={step.rust === null ? '–' : ms(step.rust)} />,
  },
  { key: 'wall', label: 'Whole, ms', render: (step) => <Figure text={ms(step.wall)} /> },
];

function Figure({ text }: { text: string }) {
  return <span className={styles.number}>{text}</span>;
}

function State({ timed }: { timed: Timed | undefined }) {
  if (!timed) return <StateChip>not asked yet</StateChip>;
  if (timed.answer.state === 'ok') return <StateChip tone="ok">answered</StateChip>;
  return <StateChip>{timed.answer.state === 'refused' ? 'refused' : 'not available'}</StateChip>;
}

const inWords = (call: LabCall, timed: Timed | undefined): string => {
  if (!timed) return '';
  return timed.answer.state === 'ok'
    ? call.words(timed.answer.value as never)
    : timed.answer.reason;
};

function Bench({ state, wide }: { state: LabState; wide: boolean }) {
  const kind: SampleKind = state === 'missing' ? 'full' : state;
  const calls = useMemo(() => callsFor(kind), [kind]);
  const [report, setReport] = useState<Report>(NOTHING);
  const [measuredAt, setMeasuredAt] = useState<string | null>(null);
  const [picked, setPicked] = useState('Autopsy');

  useEffect(() => {
    let here = true;
    // A client of its own, so that the times have the load in them.
    const maths = createClient(
      state === 'missing' ? { address: () => publicUrl('/wasm/missing.wasm') } : {},
    );
    void measure(
      maths,
      kind,
      (next) => {
        setReport(next);
        setMeasuredAt(new Date().toISOString());
      },
      () => here,
    );
    return () => {
      here = false;
      maths.stop();
    };
  }, [kind, state]);

  const { done, graphic, held, loads, many, problem, still } = report;
  const chosen = calls.find((call) => call.name === picked) ?? calls[0]!;
  const timed = done[chosen.name];
  const failed: Source | null =
    problem === null ? null : { state: 'unknown', asOf: null, reason: problem };
  const notYet: Source = { state: 'unknown', asOf: null, reason: 'Not measured yet' };
  const answers = Object.values(done).filter((item) => item.answer.state === 'ok').length;

  const columns: Column<LabCall>[] = [
    { key: 'name', label: 'Function', render: (call) => call.name },
    { key: 'state', label: 'State', render: (call) => <State timed={done[call.name]} /> },
    {
      key: 'rust',
      label: 'In Rust, ms',
      render: ({ name }) => {
        const answer = done[name]?.answer;
        return <Figure text={answer?.state === 'ok' ? ms(answer.ms) : '–'} />;
      },
    },
    {
      key: 'wall',
      label: 'Whole, ms',
      render: ({ name }) => (
        <Figure text={done[name]?.answer.state === 'ok' ? ms(done[name].wall) : '–'} />
      ),
    },
    {
      key: 'words',
      label: 'Answer',
      render: (call) => <span className={styles.wrap}>{inWords(call, done[call.name])}</span>,
    },
  ];

  return (
    <div className={styles.bench} data-finished={report.finished}>
      <Panel
        hero
        className={styles.hero}
        title={`${whole(MANY)} events, binned in Rust`}
        source={failed ?? (graphic ? SAMPLE : notYet)}
      >
        {graphic ? (
          <Waterfall
            label="Events by run"
            {...graphic}
            unit="events"
            laneHeight={wide ? 44 : 12}
            timeZone="UTC"
          />
        ) : null}
      </Panel>

      <Panel
        className={styles.times}
        title="Time in this browser"
        source={failed ?? (many.length ? { state: 'live', asOf: measuredAt } : notYet)}
      >
        {loads.length || many.length ? (
          <>
            <DataTable
              label="Times"
              columns={STEP_COLUMNS}
              rows={[...loads, ...many]}
              rowKey={(step) => step.name}
            />
            <Meta>
              Held: {held === null ? NOT_KNOWN : `${whole(held)} events`}. Longest stop of the page
              while sending: {still === null ? NOT_KNOWN : `${ms(still)} ms`}. The questions were
              asked 5 times; this is the middle one.
            </Meta>
          </>
        ) : null}
      </Panel>

      <Panel
        className={styles.calls}
        title={`Functions, ${answers} of ${calls.length} answered`}
        source={SAMPLE}
      >
        <DataTable
          label="Functions"
          columns={columns}
          rows={calls}
          rowKey={(call) => call.name}
          selectedKey={chosen.name}
          onSelect={setPicked}
        />
      </Panel>

      <Panel className={styles.input} title={`Input of ${chosen.name}`} source={SAMPLE}>
        <pre className={styles.text} tabIndex={0} aria-label={`Input of ${chosen.name}`}>
          {lines(chosen.input)}
        </pre>
      </Panel>
      <Panel
        className={styles.answer}
        title={`Answer, ${chosen.crate}`}
        source={
          timed?.answer.state === 'ok'
            ? SAMPLE
            : {
                state: 'unknown',
                asOf: null,
                reason: timed ? timed.answer.reason : 'Not asked yet',
              }
        }
      >
        {timed?.answer.state === 'ok' ? (
          <pre className={styles.text} tabIndex={0} aria-label={`Answer of ${chosen.name}`}>
            {lines(timed.answer.value)}
          </pre>
        ) : null}
      </Panel>
    </div>
  );
}

/** /lab/wasm. `?state=` picks what the functions are given. */
export default function WasmLab() {
  const [params, setParams] = useSearchParams();
  const state = STATES.find((item) => item.value === params.get('state'))?.value ?? 'full';
  const wide = useWide();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    document.title = 'Rust maths · VetaOS';
  }, []);
  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <h1>Rust maths</h1>
        <Meta>All input is made up. The times are real: each function is asked once, cold.</Meta>
        <div className={styles.controls}>
          <Segments
            ariaLabel="What the functions are given"
            options={STATES}
            value={state}
            onSelect={(next) => setParams({ state: next }, { replace: true })}
          />
          <Btn onClick={() => setTurn((old) => old + 1)}>Measure again</Btn>
        </div>
      </header>
      <Bench key={`${state} ${turn}`} state={state} wide={wide} />
    </main>
  );
}
