import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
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

export function G14ElectronicsBenchExample() {
  const [selectedId, setSelectedId] = useState(EXAMPLE_PARTS[0]!.id);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selected =
    EXAMPLE_PARTS.find((part) => part.id === selectedId) ?? EXAMPLE_PARTS[0]!;

  const handleRowKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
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
    <section
      className={styles.bench}
      aria-label="Electronics bench · Example data"
      data-testid="g14-bench"
    >
      <header className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>Workshop project</p>
          <h3 className={styles.panelTitle}>Electronics bench</h3>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.chip}>Example data</span>
          <span className={styles.chip}>Design target, not implemented</span>
          <span className={styles.chip}>Read-only</span>
        </div>
      </header>

      <p className={styles.note} data-testid="g14-provenance">
        Example data · Not live / Not probed
      </p>

      <div className={styles.benchGrid}>
        <div className={styles.sectionBlock}>
          <p className={styles.eyebrow}>Parts · Example data</p>
          <ul className={styles.rows} aria-label="Parts - Example data">
            {EXAMPLE_PARTS.map((part, index) => {
              const isSelected = part.id === selected.id;
              return (
                <li key={part.id}>
                  <button
                    type="button"
                    ref={(element) => {
                      rowRefs.current[part.id] = element;
                    }}
                    className={`${styles.rowBtn} ${isSelected ? styles.rowBtnSelected : ''}`}
                    data-testid={`g14-part-${part.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => setSelectedId(part.id)}
                    onKeyDown={(event) => handleRowKeyDown(event, index)}
                  >
                    <span className={styles.rowTitle}>{part.title}</span>
                    <span className={styles.rowMain}>{part.main}</span>
                    <span className={styles.rowMeta}>{part.meta}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className={styles.sectionBlock} data-testid="g14-last-test">
          <p className={styles.eyebrow}>Last test · Example data</p>
          <p className={styles.answerTitle}>Unverified · Example data</p>
          <p className={styles.metaLine}>Last known · Example data · 14:02</p>
          <p className={styles.bodyCopy}>No bench read exists in this build.</p>
        </div>

        <div className={styles.sectionBlock}>
          <p className={styles.eyebrow}>Saved photos · Example data</p>
          <div className={styles.photoRow}>
            {EXAMPLE_PHOTOS.map((time) => (
              <div
                key={time}
                className={styles.photoTile}
                data-testid={`g14-photo-${time}`}
              >
                <span className={styles.rowMain}>Saved photo, not live</span>
                <span className={styles.rowMeta}>
                  {`Placeholder · ${time} · Example data`}
                </span>
                <span className={styles.rowMeta}>
                  No photo is captured, stored or shown.
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className={styles.sectionBlock} data-testid="g14-next-step">
          <p className={styles.eyebrow}>Next safe step</p>
          <p className={styles.answerTitle}>{`Confirm ${selected.title}`}</p>
          <p className={styles.bodyCopy}>{selected.step}</p>
          <p className={styles.note}>Example data · Design target, not implemented</p>

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.plainBtn}
              data-testid="g14-action-stop-test"
              disabled
              aria-describedby="g14-actions-note"
            >
              Stop test
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              data-testid="g14-action-retention"
              disabled
              aria-describedby="g14-actions-note"
            >
              Request photo retention
            </button>
            <button
              type="button"
              className={styles.plainBtn}
              data-testid="g14-action-recheck"
              disabled
              aria-describedby="g14-actions-note"
            >
              Recheck bench state
            </button>
          </div>
          <p className={styles.note} id="g14-actions-note" data-testid="g14-actions-note">
            {ACTIONS_REASON}
          </p>

          <div className={styles.sectionBlock}>
            <p className={styles.eyebrow}>Named entries · Example data</p>
            <ul className={styles.rows} aria-label="Named entries - Example data">
              <li className={styles.entryRow}>Workshop project · Example data</li>
              <li className={styles.entryRow}>Camera access · Example data</li>
            </ul>
            <p className={styles.note}>
              Named entries only. No navigation, camera access or permission change happens from
              this example.
            </p>
          </div>
        </div>
      </div>

      <p className={styles.footerNote}>Design target, not implemented · Example data</p>
    </section>
  );
}
