import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import type { NamedAction } from '../../../actions/namedActions';
import { SourceLabel, stationStateLabel, type StationDataState } from '../../../components/StationReadout';
import { Panel, type SourceState } from '../../../components/deck';
import { Btn, KeyValue, Row, StateChip } from '../../../components/kit/kit';
import type { Fitness } from '../useFitness';
import styles from './Sources.module.css';

export const SOURCE = 'Hevy / MyFitnessPal / Fitdays';

/** Source rows only. The build has no read probe, so every provider stays unverified. */
const PROVIDERS: readonly { id: string; tag: string }[] = [
  { id: 'hevy', tag: 'Hevy · Workouts' },
  { id: 'myfitnesspal', tag: 'MyFitnessPal · Nutrition' },
  { id: 'fitdays', tag: 'Fitdays · Body metrics' },
];

const SCOPE = {
  look: 'Opening Connections shows the existing route. It never changes access.',
  denied: 'Opening Connections shows the access route. It does not restore access.',
};

function stateBody(state: StationDataState, noun: string): string {
  if (state === 'denied') return `${SOURCE} denied this read.`;
  if (state === 'empty') return `${SOURCE} returned no ${noun}.`;
  return `${SOURCE} is not connected in this build. Nothing on this screen comes from them.`;
}

const OpenConnections = ({ action }: { action: NamedAction }) => (
  <Btn action={action} data-testid="fitness-open-connections">
    Open Connections
  </Btn>
);

const MARK: Record<StationDataState, string> = { denied: '⊘', empty: '○', unavailable: '◇' };
const HEADING: Record<StationDataState, string> = { denied: 'Access denied', empty: 'Empty', unavailable: 'Unavailable' };

/** One line about the apps that could feed this screen, with the way there. It opens for the reason. */
export function SourceLine({ state, pane, noun, action }: {
  state: StationDataState;
  pane: string;
  noun: string;
  action: NamedAction;
}) {
  const box = useRef<HTMLDetailsElement>(null);
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Escape' || !box.current?.open) return;
    event.stopPropagation();
    box.current.open = false;
    box.current.querySelector('summary')?.focus();
  };
  return (
    <div className={styles.source}>
      <details
        ref={box}
        className={styles.line}
        data-testid={`fitness-${pane}-state`}
        data-state={state}
        role={state === 'denied' ? 'alert' : undefined}
        onKeyDown={onKeyDown}
      >
        <summary>
          <span className={styles.mark} aria-hidden="true">
            {MARK[state]}
          </span>
          <SourceLabel
            source={SOURCE}
            stateLabel={stationStateLabel(state)}
            region={pane}
            testId={`fitness-${pane}-source`}
          />
        </summary>
        <div className={styles.more}>
          <h3>{HEADING[state]}</h3>
          <p>{stateBody(state, noun)}</p>
          {state === 'denied' ? (
            <p data-testid="fitness-denied-cleared">Access denied. No rows shown. No cached fallback.</p>
          ) : null}
          <p>
            Route{' '}
            <ActionButton action={action} className={styles.route} data-testid="fitness-route-connections">
              Settings, Connections
            </ActionButton>
          </p>
          {state === 'empty' ? null : (
            <p data-testid="fitness-scope-caption">{state === 'denied' ? SCOPE.denied : SCOPE.look}</p>
          )}
        </div>
      </details>
      {state === 'empty' ? null : <OpenConnections action={action} />}
    </div>
  );
}

function Inspector({ tag, action, onClose }: { tag: string; action: NamedAction; onClose: () => void }) {
  return (
    <aside className={styles.inspector} aria-labelledby="fitness-inspector-title" data-testid="fitness-inspector">
      <p className={styles.quiet}>Selected source</p>
      <h3 id="fitness-inspector-title">{tag}</h3>
      <KeyValue
        rows={[
          ['State', '◇ Unverified'],
          ['Last sync', 'Not probed'],
          ['Reason', 'Not probed'],
          ['Freshness cutoff', 'UNKNOWN'],
          [
            'Route',
            <ActionButton
              key="route"
              action={action}
              className={styles.route}
              data-testid="fitness-inspector-route-connections"
            >
              Settings, Connections
            </ActionButton>,
          ],
        ]}
      />
      <p className={styles.quiet}>
        What stays empty: nothing from this source is shown until a read succeeds. Its status is Example data,
        not a provider read.
      </p>
      <div className={styles.open}>
        <Btn onClick={onClose}>Close details</Btn>
        <p>Esc closes details. Focus stays on the selected row.</p>
      </div>
    </aside>
  );
}

/** The provider rows of the `local` read state: three names that nobody has asked yet. */
export function Providers({ pane, action }: { pane: string; action: NamedAction }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const rows = useRef<HTMLUListElement>(null) as RefObject<HTMLUListElement | null>;
  const at = PROVIDERS.findIndex((item) => item.id === selected);
  const focusRow = (index: number) => rows.current?.querySelectorAll('button')[index]?.focus();

  // In the capture phase, so that Escape closes the details and does not leave the screen.
  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      rows.current?.querySelectorAll('button')[at]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [open, at]);

  const show = (index: number) => {
    setSelected(PROVIDERS[index]!.id);
    setOpen(true);
  };
  const onKeyDown = (event: ReactKeyboardEvent, index: number) => {
    const last = PROVIDERS.length - 1;
    const next = {
      ArrowDown: Math.min(index + 1, last),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: last,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setSelected(PROVIDERS[next]!.id);
      focusRow(next);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      show(index);
    }
  };

  return (
    <Panel
      title="Sources"
      source={{ state: 'unknown', asOf: null, reason: 'No source has been asked yet.' }}
      className={styles.providers}
    >
      <SourceLabel source={SOURCE} stateLabel="Unverified · not probed" region={pane} testId={`fitness-${pane}-source`} />
      <div className={styles.columns}>
        <section data-testid="fitness-brief" aria-label="Brief" className={styles.brief}>
          <h3>No source has been probed</h3>
          <p>
            From these three: No training rings, targets, or readings are drawn until a read succeeds. The rest
            of this screen is a sample, or what you typed in.
          </p>
          <div className={styles.open}>
            <OpenConnections action={action} />
            <p data-testid="fitness-scope-caption">{SCOPE.look}</p>
          </div>
        </section>
        <div>
          <p className={styles.quiet} data-testid="fitness-sources-provenance">
            Sources: Example data
          </p>
          <ul ref={rows} className={styles.rows} data-testid="fitness-source-rows" aria-label="Example sources">
            {PROVIDERS.map((item, index) => (
              <li key={item.id} data-testid={`fitness-row-${item.id}`}>
                <Row
                  title={item.tag}
                  meta="Example · Last sync not probed"
                  trailing="◇ Unverified"
                  selected={selected === item.id}
                  tabIndex={selected === item.id || (at < 0 && index === 0) ? 0 : -1}
                  aria-current={selected === item.id ? 'true' : undefined}
                  onClick={() => show(index)}
                  onKeyDown={(event) => onKeyDown(event, index)}
                />
              </li>
            ))}
          </ul>
        </div>
        {open && at >= 0 ? (
          <Inspector
            tag={PROVIDERS[at]!.tag}
            action={action}
            onClose={() => {
              setOpen(false);
              focusRow(at);
            }}
          />
        ) : null}
      </div>
    </Panel>
  );
}

const TONE = { live: 'ok', stale: 'wait', sample: 'idle', unknown: 'idle' } as const satisfies Record<SourceState, string>;

/** Where the numbers may come from, in the order in which they count. */
export function SourceOrder({ fitness }: { fitness: Fitness }) {
  const { typed, typedState } = fitness;
  const count = typed.log.sets.length;
  const items: readonly { name: string; say: string; state: SourceState; word: string }[] = [
    {
      name: 'Apple Health',
      state: 'unknown',
      word: 'no file read',
      say: 'An export from the iPhone. Its own app comes later.',
    },
    {
      name: 'Typed in by you',
      state: typedState,
      word: count ? `${count} ${count === 1 ? 'set' : 'sets'}` : 'none yet',
      say: 'Kept in local storage of this browser for now.',
    },
    { name: 'Scale export', state: 'unknown', word: 'not built', say: 'Weight from a file of your scale.' },
    { name: 'Hevy', state: 'unknown', word: 'later', say: 'Workouts by its own export.' },
  ];
  return (
    <Panel
      title="Where numbers come from"
      source={
        count
          ? { state: typedState, asOf: typed.log.sets.reduce((last, set) => (set.time > last ? set.time : last), '') }
          : { state: 'unknown', asOf: null, reason: 'Nothing read yet. All of it stays on this Mac.' }
      }
      className={styles.order}
      data-testid="fitness-source-order"
    >
      <ol>
        {items.map((item, index) => (
          <li key={item.name}>
            <span className={styles.number} aria-hidden="true">
              {index + 1}
            </span>
            <strong>{item.name}</strong>
            <StateChip tone={TONE[item.state]}>{item.word}</StateChip>
            <span className={styles.quiet}>{item.say}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
