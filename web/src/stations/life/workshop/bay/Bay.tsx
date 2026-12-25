import type { ReactNode, Ref } from 'react';
import { Panel, Wire, type Source, type WireEdge, type WireNode } from '../../../../components/deck';
import { Btn, Meta } from '../../../../components/kit/kit';
import type { NamedAction } from '../../../../actions/namedActions';
import styles from './Bay.module.css';

export interface RecordingLightState {
  on: boolean;
  /** What the light says, in words. The colour never says it alone. */
  word: string;
}

/**
 * The recording light. It has no way to be switched off, folded away or scrolled away: the bay keeps it in
 * its top line, over everything else in the bay, for as long as the bay is open.
 */
export function RecordingLight({ light, testId }: { light: RecordingLightState; testId: string }) {
  return (
    <p className={styles.light} data-on={light.on || undefined} data-testid={testId} role="status">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2.5 2.5h11v11h-11z" />
        {light.on ? <path className={styles.lit} d="M5 5h6v6H5z" /> : null}
      </svg>
      <span>
        <span className={styles.lightName}>Recording light</span>
        <span className={styles.lightWord}>{light.word}</span>
      </span>
    </p>
  );
}

/** The screen of one pinned project: a top line that stays, and its work area under it. */
export function Bay({
  title,
  facts,
  lead,
  light,
  tools,
  children,
  ref,
  ...rest
}: {
  title: string;
  /** Pairs of short lines about the bay: where it is, where its data comes from. */
  facts: ReadonlyArray<readonly [ReactNode, ReactNode]>;
  /** Goes before the title, so that it is also first in the Tab order. */
  lead?: ReactNode;
  light?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
  'data-testid': string;
  'data-read-state'?: string;
}) {
  return (
    <div {...rest} ref={ref} className={styles.bay}>
      <header className={styles.top}>
        {lead}
        <h2 className={styles.title}>{title}</h2>
        {facts.map(([first, second], index) => (
          <div key={index} className={styles.facts}>
            <Meta>{first}</Meta>
            <Meta>{second}</Meta>
          </div>
        ))}
        <div className={styles.end}>
          {light}
          {tools}
        </div>
      </header>
      {children}
    </div>
  );
}

/** A frame with no picture in it. Dotted rows are the deck's mark for "no reading". */
export function Viewfinder({
  tag,
  title,
  copy,
  note,
  testId,
}: {
  tag: string;
  title: string;
  copy: string;
  note: string;
  testId: string;
}) {
  return (
    <div className={styles.finder} data-testid={testId}>
      <svg className={styles.finderMarks} aria-hidden="true">
        <path d="M0 0" />
        <line x1="50%" x2="50%" y1="0" y2="8" />
        <line x1="0" x2="8" y1="50%" y2="50%" />
      </svg>
      <span className={styles.finderTag}>{tag}</span>
      <div className={styles.finderText}>
        <p className={styles.finderTitle}>{title}</p>
        <p>{copy}</p>
        <p className={styles.low}>{note}</p>
      </div>
    </div>
  );
}

/** Stop with its lamp beside it. In the example views nothing captures, so both are off and nothing is red. */
export function StopRow({
  prefix,
  reason,
  reasonId,
  reasonTestId,
}: {
  prefix: string;
  reason: string;
  reasonId: string;
  reasonTestId?: string;
}) {
  return (
    <div className={styles.stopRow} data-testid={`${prefix}-stop-row`}>
      <Btn
        className={styles.stop}
        data-testid={`${prefix}-stop`}
        disabled
        aria-describedby={reasonId}
      >
        <span aria-hidden="true">■</span> Stop
      </Btn>
      <div className={styles.indicator} data-testid={`${prefix}-indicator`}>
        <p className={styles.lamp}>
          <span aria-hidden="true">□</span> Indicator off
        </p>
        <p>Indicator lamp beside Stop. On only while capturing.</p>
        <p id={reasonId} data-testid={reasonTestId}>
          {reason}
        </p>
      </div>
    </div>
  );
}

export type StopPoint = 'source' | 'permission' | 'items';

const CHAIN: ReadonlyArray<{ id: StopPoint | 'screen'; label: string; good: string }> = [
  { id: 'source', label: 'Source', good: 'reached' },
  { id: 'permission', label: 'Permission', good: 'not refused' },
  { id: 'items', label: 'Items', good: 'read' },
  { id: 'screen', label: 'This screen', good: 'shown' },
];

function chain(stop: StopPoint, word: string) {
  const at = CHAIN.findIndex((step) => step.id === stop);
  const nodes: WireNode[] = CHAIN.map((step, index) => ({
    id: step.id,
    label: step.label,
    signal:
      index < at
        ? { tone: 'ok', word: step.good }
        : index === at
          ? { tone: stop === 'items' ? 'idle' : 'wait', word }
          : { tone: 'idle', word: 'nothing arrives' },
  }));
  const edges: WireEdge[] = CHAIN.slice(1).map((step, index) => ({
    id: step.id,
    from: CHAIN[index]!.id,
    to: step.id,
    signal: index < at ? { tone: 'ok', word: 'open' } : { tone: 'idle', word: 'nothing passes' },
  }));
  return { nodes, edges };
}

const CHAINS = {
  empty: chain('items', '0 items'),
  unavailable: chain('source', 'not reached'),
  denied: chain('permission', 'refused'),
};

/** The bay when there is nothing to show. The hero says at which step the data stops. */
export function BayState({
  state,
  title,
  heading,
  source,
  testId,
  footer,
  children,
}: {
  state: keyof typeof CHAINS;
  title: string;
  heading: string;
  source: Source;
  testId: string;
  footer: string;
  children: ReactNode;
}) {
  const { nodes, edges } = CHAINS[state];
  return (
    <Panel hero title={title} source={source} className={styles.state} headingLevel={3}>
      <div className={styles.dead}>
        <div
          className={styles.stateText}
          data-testid={testId}
          data-state={state}
          role={state === 'denied' ? 'alert' : 'status'}
        >
          <h4 className={styles.stateHeading}>{heading}</h4>
          {children}
        </div>
        <div className={styles.chain}>
          <Wire label="Where it stops · simulated" nodes={nodes} edges={edges} />
          <Meta>{footer}</Meta>
        </div>
      </div>
    </Panel>
  );
}

/** The one button of a refused bay, with what it does not do. */
export function OpenSettings({ action, testId }: { action: NamedAction; testId: string }) {
  return (
    <div className={styles.recover}>
      <Btn variant="chosen" action={action} data-testid={testId}>
        Open Settings
      </Btn>
      <p>Opens Settings · no permission change.</p>
    </div>
  );
}

export function Recheck({
  label,
  testId,
  reason,
}: {
  label: string;
  testId: string;
  reason: string;
}) {
  const id = `${testId}-reason`;
  return (
    <div className={styles.recover}>
      <Btn data-testid={testId} disabled aria-describedby={id}>
        {label}
      </Btn>
      <p id={id} data-testid={id}>
        {reason}
      </p>
    </div>
  );
}

/** Name and value on one line each, for the small tables of a bay. */
export function Facts({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <dl className={styles.kv}>
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
