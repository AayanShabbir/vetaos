import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Meta, StateChip } from '../../../components/kit/kit';
import { useActions } from './bay/useActions';
import { Blueprint } from './Blueprint';
import styles from './G10WorkshopExample.module.css';

interface ExamplePart {
  id: string;
  title: string;
  main: string;
  meta: string;
  step: string;
}

// Example fixtures only. No part, test, photo, timestamp or bench read is live.
const EXAMPLE_PARTS: readonly ExamplePart[] = [
  {
    id: 'part-r3',
    title: 'Part R3',
    main: 'Resistor · Example data',
    meta: 'Unverified · Example data',
    step: 'Confirm Part R3 value in the parts list before any test.',
  },
  {
    id: 'part-r1',
    title: 'Part R1',
    main: 'Bench lamp driver · Example data',
    meta: 'Unverified · Example data',
    step: 'Confirm Part R1 wiring in the Workshop project before any test.',
  },
  {
    id: 'part-c2',
    title: 'Part C2',
    main: 'Capacitor · Example data',
    meta: 'Unverified · Example data',
    step: 'Confirm Part C2 value in the parts list before any test.',
  },
];

const EXAMPLE_PHOTOS: readonly string[] = ['14:02', '13:48'];

const ACTIONS_REASON =
  'Disabled · design example only. No bench, test runner, device or photo store exists in this build. Default: No new stored photos.';

function nextIndexFor(key: string, index: number, length: number): number | null {
  if (key === 'ArrowDown') return Math.min(index + 1, length - 1);
  if (key === 'ArrowUp') return Math.max(index - 1, 0);
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return null;
}

const SAMPLE: Source = { state: 'sample', asOf: null };
const NO_BENCH: Source = { state: 'unknown', asOf: null, reason: 'no bench is read in this build' };

/** The strip under the drawing, as on a real sheet: what it is, where it comes from, what may be done to it. */
const SHEET = [
  ['Workshop project', 'Electronics bench'],
  ['Source', 'Example data · Not live / Not probed'],
  ['State', 'Design target, not implemented'],
  ['Size', '120 × 80 mm · example'],
  ['Access', 'Read-only'],
] as const;

export function G14ElectronicsBenchExample() {
  const [selectedId, setSelectedId] = useState(EXAMPLE_PARTS[0]!.id);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selected = EXAMPLE_PARTS.find((part) => part.id === selectedId) ?? EXAMPLE_PARTS[0]!;

  const actions = useMemo<NamedAction[]>(
    () => [
      {
        name: 'workshop.choosePart',
        label: (id) => `Show ${EXAMPLE_PARTS.find((part) => part.id === id)?.title ?? 'a part'} in the blueprint`,
        blocked: (id) => (EXAMPLE_PARTS.some((part) => part.id === id) ? null : 'There is no such part.'),
        run: setSelectedId,
      },
    ],
    [],
  );
  useActions(actions);

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const nextIndex = nextIndexFor(event.key, index, EXAMPLE_PARTS.length);
    if (nextIndex !== null) {
      event.preventDefault();
      const next = EXAMPLE_PARTS[nextIndex];
      if (!next) return;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const part = EXAMPLE_PARTS[index];
      if (!part) return;
      setSelectedId(part.id);
    }
  };

  return (
    <section className={styles.bench} aria-label="Electronics bench · Example data" data-testid="g14-bench">
      <Panel
        hero
        title="Blueprint · bench lamp, taken apart"
        source={SAMPLE}
        className={styles.sheet}
        headingLevel={3}
      >
        <Blueprint
          parts={EXAMPLE_PARTS}
          selectedId={selected.id}
          action={actions[0]!}
          buttonRef={(id, element) => {
            rowRefs.current[id] = element;
          }}
          onKeyDown={handleRowKeyDown}
        />
        <dl className={styles.strip} data-testid="g14-provenance">
          {SHEET.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <div className={styles.under}>
        <Panel title="Next safe step" source={SAMPLE} headingLevel={3} data-testid="g14-next-step">
          <div>
            <p className={styles.step}>
              <StateChip tone="wait">{`Confirm ${selected.title}`}</StateChip>
            </p>
            <p className={styles.strong}>{selected.step}</p>
            <Meta>Example data · Design target, not implemented</Meta>
          </div>
          <div className={styles.actions}>
            <Btn data-testid="g14-action-stop-test" disabled aria-describedby="g14-actions-note">
              Stop test
            </Btn>
            <Btn
              className={styles.primaryBtn}
              data-testid="g14-action-retention"
              disabled
              aria-describedby="g14-actions-note"
            >
              Request photo retention
            </Btn>
            <Btn data-testid="g14-action-recheck" disabled aria-describedby="g14-actions-note">
              Recheck bench state
            </Btn>
          </div>
          <p id="g14-actions-note" data-testid="g14-actions-note">
            {ACTIONS_REASON}
          </p>
        </Panel>

        <Panel title="Last test · Example data" source={NO_BENCH} headingLevel={3} data-testid="g14-last-test">
          <div>
            <p className={styles.strong}>Unverified · Example data</p>
            <p>Last known · Example data · 14:02</p>
            <p>No bench read exists in this build.</p>
          </div>
          <div>
            <p className={styles.strong}>Named entries · Example data</p>
            <ul className={styles.plain} aria-label="Named entries - Example data">
              <li>Workshop project · Example data</li>
              <li>Camera access · Example data</li>
            </ul>
            <Meta>
              Named entries only. No navigation, camera access or permission change happens from this example.
            </Meta>
          </div>
        </Panel>

        <Panel title="Saved photos" source={SAMPLE} headingLevel={3}>
          <div className={styles.photos}>
            {EXAMPLE_PHOTOS.map((time) => (
              <div key={time} className={styles.photo} data-testid={`g14-photo-${time}`}>
                <span className={styles.strong}>Saved photo, not live</span>
                <span>{`Placeholder · ${time} · Example data`}</span>
                <span>No photo is captured, stored or shown.</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </section>
  );
}
