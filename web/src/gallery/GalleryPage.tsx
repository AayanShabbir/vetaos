import { useEffect, useRef } from 'react';
import { Chart, HarnessOrb, ThinkingOrb } from '../components';
import {
  Btn,
  Empty,
  KeyValue,
  Meter,
  Panel,
  Row,
  RowList,
  SearchField,
  StateChip,
  TaskCard,
} from '../components/kit/kit';
import { SourceLabel, StationStateView } from '../components/StationReadout';
import { V5Charts } from '../components/V5Charts';
import { HARNESS_TOTAL_COUNT } from '../data/engineProvenance';
import { HARNESS_SPECS } from '../data/harnesses';
import styles from './Gallery.module.css';
import { KitShowcase } from './KitShowcase';

declare global {
  interface Window {
    GridStack?: {
      init: (
        opts: Record<string, unknown>,
        el: HTMLElement | string,
      ) => { destroy: (removeDOM?: boolean) => void };
    };
  }
}

const DAY = 86400;
const T0 = 1764201600;
const TIMES = [0, 1, 2, 3, 4, 5, 6].map((i) => T0 + i * DAY);
const ORB_STATES = ['working', 'idle', 'attention', 'offline'] as const;

export function GalleryPage() {
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = gridRef.current;
    if (!el || !window.GridStack) return;
    const grid = window.GridStack.init(
      { column: 12, cellHeight: 48, margin: 8, float: true, disableResize: true },
      el,
    );
    return () => {
      grid.destroy(false);
    };
  }, []);

  return (
    <div className={styles.page}>
      <main className={styles.main} data-testid="route-gallery">
        <header className={styles.pageHeader}>
          <h1 className={styles.pageTitle}>VetaOS components</h1>
          <p className={styles.lede}>
            Two layers. Apple stations use the system font stack and rounded materials. Engine keeps
            the Pencil HUD.
          </p>
        </header>

        <section id="engine-kit" className={styles.section}>
          <h2>Engine design system</h2>
          <KitShowcase />
        </section>

        <section id="layers" className={styles.section}>
          <h2 className={styles.sectionTitle}>Two layers</h2>
          <p className={styles.states}>
            Apple dark · Engine HUD · Reduced transparency fallback is opaque
          </p>
          <div className={styles.row}>
            <div className={`${styles.cell} ${styles.layerAppleCard} apple-type`}>
              <strong className={styles.layerAppleTitle}>Life</strong>
              <span className={`${styles.cap} ${styles.layerAppleCap}`}>Apple dark · 32px row</span>
              <span className="tabular-nums">08:41</span>
            </div>
            <div className={`${styles.cell} ${styles.layerEngineCard}`} data-space="engine">
              <strong className={styles.layerEngineTitle}>Engine</strong>
              <span className={styles.cap}>HUD · cyan means interactive</span>
              <span className={`tabular-nums ${styles.layerEngineTime}`}>08:41</span>
            </div>
          </div>
        </section>

                <section id="button" className={styles.section}>
          <h2 className={styles.sectionTitle}>Button</h2>
          <p className={styles.states}>Outline · Chosen · Quiet · Danger · Icon · Disabled</p>
          <div className={styles.row}>
            <div className={styles.cell}>
              <Btn>Start session</Btn>
              <span className={styles.cap}>Outline</span>
            </div>
            <div className={styles.cell}>
              <Btn variant="chosen">Save draft</Btn>
              <span className={styles.cap}>Chosen</span>
            </div>
            <div className={styles.cell}>
              <Btn variant="quiet">Cancel</Btn>
              <span className={styles.cap}>Quiet</span>
            </div>
            <div className={styles.cell}>
              <Btn variant="danger">Retry</Btn>
              <span className={styles.cap}>Danger</span>
            </div>
            <div className={styles.cell}>
              <Btn icon aria-label="Add">
                +
              </Btn>
              <span className={styles.cap}>Icon</span>
            </div>
            <div className={styles.cell}>
              <Btn disabled>Unavailable</Btn>
              <span className={styles.cap}>Disabled</span>
            </div>
          </div>
        </section>

        <section id="menubar" className={styles.section}>
          <h2 className={styles.sectionTitle}>Menu bar</h2>
          <p className={styles.states}>
            Default · Active station · Hover · Focus · Loading: n/a · Empty: n/a · Error: n/a
          </p>
          <div className={styles.stage}>
            <header
              className={`${styles.vetaMenubar} apple-material-thin`}
              role="banner"
              aria-label="VetaOS"
            >
              <div className={styles.vetaMenubarLeft}>
                <a className={styles.vetaBrand} href="#life">
                  <svg className={styles.vetaBrandMark} viewBox="0 0 16 16" aria-hidden="true">
                    <rect width="16" height="16" rx="4" fill="var(--apple-system-blue)" />
                    <path
                      d="M4 11.5 L8 4.5 L12 11.5"
                      fill="none"
                      stroke="var(--apple-white)"
                      strokeWidth="1.5"
                    />
                  </svg>
                  <span>VetaOS</span>
                </a>
                <span>Life</span>
              </div>
              <div className={styles.vetaMenubarRight}>
                <button className={styles.vetaMenuBtn} type="button">
                  Veta
                </button>
                <button className={styles.vetaMenuBtn} type="button">
                  Search
                </button>
                <span className={styles.vetaStatus}>
                  <span className={styles.vetaStatusDot} aria-hidden="true" />
                  Ready
                </span>
                <time className={`${styles.vetaClock} tabular-nums`}>9:41</time>
              </div>
            </header>
          </div>
        </section>

        <section id="dock" className={styles.section}>
          <h2 className={styles.sectionTitle}>Dock</h2>
          <p className={styles.states}>
            Resting · Active · Magnified · Focus · Loading · Empty · Error
          </p>
          <div className={styles.stage}>
            <nav className={`${styles.vetaDock} apple-material-regular`} aria-label="Stations, resting">
              <button
                className={styles.dockStation}
                type="button"
                data-label="Life"
                aria-current="page"
                aria-label="Life"
              >
                <svg className={styles.dockStationIcon} viewBox="0 0 48 48" aria-hidden="true">
                  <rect width="48" height="48" rx="12" fill="var(--apple-system-blue)" />
                  <path d="M14 26 V34 H22 V28 H26 V34 H34 V26 L24 16 Z" fill="var(--apple-white)" />
                </svg>
                <span className={styles.dockStationDot} />
              </button>
              <button className={styles.dockStation} type="button" data-label="School" aria-label="School">
                <svg className={styles.dockStationIcon} viewBox="0 0 48 48" aria-hidden="true">
                  <rect width="48" height="48" rx="12" fill="var(--apple-system-orange)" />
                </svg>
                <span className={styles.dockStationDot} />
              </button>
              <button className={styles.dockStation} type="button" data-label="Engine" aria-label="Engine">
                <svg className={styles.dockStationIcon} viewBox="0 0 48 48" aria-hidden="true">
                  <rect width="48" height="48" rx="12" fill="var(--apple-bg-elevated)" />
                  <circle cx="24" cy="24" r="8" fill="none" stroke="var(--hv-accent)" strokeWidth="2" />
                </svg>
                <span className={styles.dockStationDot} />
              </button>
            </nav>
          </div>
          <div className={styles.row} style={{ marginTop: 'var(--space-2)' }}>
            <div className={styles.cell}>
              <span className={styles.cap}>Magnified</span>
              <button
                className={`${styles.dockStation} ${styles.isMagnified}`}
                type="button"
                aria-label="School magnified"
              >
                <svg className={styles.dockStationIcon} viewBox="0 0 48 48" aria-hidden="true">
                  <rect width="48" height="48" rx="12" fill="var(--apple-system-orange)" />
                </svg>
              </button>
            </div>
            <div className={styles.cell}>
              <span className={styles.cap}>Focus</span>
              <button
                className={`${styles.dockStation} ${styles.isKeyboardFocus}`}
                type="button"
                aria-label="Fitness focused"
              >
                <svg className={styles.dockStationIcon} viewBox="0 0 48 48" aria-hidden="true">
                  <rect width="48" height="48" rx="12" fill="var(--apple-system-pink)" />
                </svg>
              </button>
            </div>
            <div className={styles.cell}>
              <span className={styles.cap}>Loading</span>
              <Empty title="Loading" loading />
            </div>
            <div className={styles.cell}>
              <span className={styles.cap}>Empty</span>
              <Empty title="No stations pinned." />
            </div>
            <div className={styles.cell}>
              <span className={styles.cap}>Error</span>
              <Empty title="Stations did not load. Retry." error />
            </div>
          </div>
        </section>

        <section id="spotlight" className={styles.section}>
          <h2 className={styles.sectionTitle}>Spotlight</h2>
          <p className={styles.states}>
            Default · Focus · Loading · Empty · Error · Centered, 52px field
          </p>
          <div className={`${styles.stage} ${styles.stageTall}`}>
            <div
              className={`${styles.vetaSpotlight} apple-material-thick`}
              role="dialog"
              aria-label="Ask Veta"
            >
              <form className={styles.vetaSpotlightField}>
                <svg
                  className={styles.vetaSpotlightIcon}
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle cx="7" cy="7" r="4.75" stroke="currentColor" strokeWidth="1.5" />
                  <path
                    d="M10.7 10.7 L14 14"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
                <input
                  className={styles.vetaSpotlightInput}
                  type="text"
                  placeholder="Ask Veta"
                  aria-label="Ask Veta"
                />
              </form>
              <ul className={styles.vetaSpotlightResults}>
                <li>
                  <button className={styles.vetaSpotlightAsk} type="button">
                    Triage all urgent tasks
                  </button>
                </li>
                <li>
                  <button className={styles.vetaSpotlightAsk} type="button">
                    Open School Brightspace
                  </button>
                </li>
                <li>
                  <button className={styles.vetaSpotlightAsk} type="button">
                    Focus Lumbar EDITH zone
                  </button>
                </li>
              </ul>
            </div>
          </div>
          <div className={styles.row} style={{ marginTop: 'var(--space-2)' }}>
            <div className={styles.cell} style={{ width: '280px' }}>
              <span className={styles.cap}>Empty</span>
              <p className={styles.vetaSpotlightNote}>Type a question, then press Return.</p>
            </div>
            <div className={styles.cell} style={{ width: '280px' }}>
              <span className={styles.cap}>Error</span>
              <p className={`${styles.vetaSpotlightNote} ${styles.isErrorNote}`}>
                Veta did not open. Press Escape and try again.
              </p>
            </div>
            <div className={styles.cell} style={{ width: '280px' }}>
              <span className={styles.cap}>Loading</span>
              <Empty title="Loading" loading />
            </div>
          </div>
        </section>

                <section id="athena-panel" className={styles.section}>
          <h2 className={styles.sectionTitle}>Veta panel</h2>
          <p className={styles.states}>Default · Empty · Error</p>
          <div className={styles.row}>
            <Panel
              title="Veta"
              meta="Two assignments are due before Friday."
              actions={<StateChip tone="ok">Life</StateChip>}
              className={styles.contentBox}
              style={{ width: '280px' }}
            >
              <SearchField label="Message Veta" placeholder="Ask about this station" />
            </Panel>
            <Panel
              title="Veta"
              meta="No messages yet. Ask something about this station."
              className={styles.contentBox}
              style={{ width: '280px' }}
            />
            <Panel className={styles.contentBox} style={{ width: '280px' }}>
              <Empty title="Veta did not answer. Send it again." error />
            </Panel>
          </div>
        </section>

                <section id="glass-window" className={styles.section}>
          <h2 className={styles.sectionTitle}>Glass window</h2>
          <p className={styles.states}>Default · Empty · Error</p>
          <div className={styles.row}>
            <Panel
              title="Today"
              meta="Three things left before 6 pm. The hardest one is first."
              className={styles.contentBox}
              style={{ width: '320px' }}
            />
            <Panel className={styles.contentBox} style={{ width: '320px' }}>
              <Empty title="Nothing scheduled. Add the first block." />
            </Panel>
            <Panel className={styles.contentBox} style={{ width: '320px' }}>
              <Empty title="Could not load this window. Try again." error />
            </Panel>
          </div>
        </section>

                <section id="card" className={styles.section}>
          <h2 className={styles.sectionTitle}>Card</h2>
          <p className={styles.states}>Default · Selected · Loading · Empty · Error</p>
          <div className={styles.row}>
            <Panel title="Readiness" meta="82%" className={styles.contentBox} style={{ width: '240px' }}>
              <Meter label="Readiness" value={82} />
              <KeyValue rows={[['Status', 'Ready']]} />
            </Panel>
            <Panel title="Selected" className={styles.contentBox} style={{ width: '240px' }}>
              <p className={styles.msg}>This panel carries the accent edge.</p>
            </Panel>
            <Panel className={styles.contentBox} style={{ width: '240px' }}>
              <Empty title="Loading" loading />
            </Panel>
            <Panel className={styles.contentBox} style={{ width: '240px' }}>
              <Empty title="No entries yet." />
            </Panel>
            <Panel className={styles.contentBox} style={{ width: '240px' }}>
              <Empty title="Failed to load. Retry." error />
            </Panel>
          </div>
        </section>

                <section id="list-row" className={styles.section}>
          <h2 className={styles.sectionTitle}>List row</h2>
          <p className={styles.states}>Default · Selected · Empty · Error</p>
          <div className={styles.stack} style={{ maxWidth: '640px' }}>
            <RowList>
              <li>
                <Row title="Morning review" meta="08:30" trailing={<StateChip tone="ok">Open</StateChip>} />
              </li>
              <li>
                <Row title="Deep work block" meta="10:00" selected trailing={<StateChip tone="wait">Next</StateChip>} />
              </li>
            </RowList>
            <Empty title="No rows match." />
            <Empty title="This row failed to sync." error />
          </div>
        </section>

                <section id="status-chip" className={styles.section}>
          <h2 className={styles.sectionTitle}>Status chip</h2>
          <p className={styles.states}>Working · Idle · Attention · Offline</p>
          <div className={styles.row}>
            <StateChip tone="ok">Working</StateChip>
            <StateChip tone="wait">Idle</StateChip>
            <StateChip tone="fail">Attention</StateChip>
            <StateChip tone="idle">Offline</StateChip>
            <StateChip tone="ok" boxed>
              Done
            </StateChip>
          </div>
        </section>

                <section id="selection" className={styles.section}>
          <h2 className={styles.sectionTitle}>Selection outline</h2>
          <p className={styles.states}>Default · Selected</p>
          <div className={styles.row}>
            <TaskCard who="Life" title="Resting row" state="Idle" tone="idle" />
            <TaskCard who="Life" title="Selected row" state="Working" tone="ok" selected />
          </div>
        </section>

                <section id="metric-tile" className={styles.section}>
          <h2 className={styles.sectionTitle}>Metric tile</h2>
          <p className={styles.states}>Default · Selected · Loading · Empty · Error</p>
          <div className={styles.row}>
            <Panel title="Sleep" meta="7:42" className={styles.contentBox} style={{ width: '200px' }} />
            <Panel title="Steps" meta="8,431" className={styles.contentBox} style={{ width: '200px' }} />
            <Panel title="Heart rate" meta="No reading yet" className={styles.contentBox} style={{ width: '200px' }}>
              <Meter label="Heart rate" value={0} />
            </Panel>
            <Panel className={styles.contentBox} style={{ width: '200px' }}>
              <Empty title="Sensor offline" error />
            </Panel>
          </div>
        </section>

                <section id="task-card" className={styles.section}>
          <h2 className={styles.sectionTitle}>Task card</h2>
          <p className={styles.states}>Default · Selected · Failed</p>
          <div className={styles.row}>
            <TaskCard who="BIO 202" title="Lab report draft" state="Waiting" tone="wait" trailing="Due Fri" />
            <TaskCard who="CS 301" title="Problem set 4" state="Done" tone="ok" trailing="Due Mon" selected />
            <TaskCard who="CS 310" title="Reading" state="Failed" tone="fail" trailing="Overdue" />
          </div>
        </section>

                <section id="athena-drawer" className={styles.section}>
          <h2 className={styles.sectionTitle}>Veta drawer</h2>
          <p className={styles.states}>Default · Thinking · Empty · Error</p>
          <div className={styles.row}>
            <Panel
              title="School"
              meta="Two assignments are due before Friday. Want me to order them by weight?"
              actions={<ThinkingOrb state="idle" size={24} decorative />}
              className={styles.contentBox}
              style={{ width: '260px' }}
            >
              <SearchField label="Message Veta" placeholder="Ask about this station" />
            </Panel>
            <Panel
              title="Thinking"
              actions={<ThinkingOrb state="thinking" size={24} decorative />}
              className={styles.contentBox}
              style={{ width: '260px' }}
            >
              <Empty title="Loading" loading />
            </Panel>
            <Panel
              title="Empty"
              meta="No messages yet. Ask something about this station."
              className={styles.contentBox}
              style={{ width: '260px' }}
            >
              <SearchField label="Message Veta" placeholder="Ask about this station" />
            </Panel>
            <Panel
              title="Error"
              meta="Veta did not answer. Send it again."
              actions={<ThinkingOrb state="alert" size={24} decorative />}
              className={styles.contentBox}
              style={{ width: '260px' }}
            >
              <SearchField label="Message Veta" placeholder="Ask about this station" />
            </Panel>
          </div>
        </section>

                <section id="chat-bar" className={styles.section}>
          <h2 className={styles.sectionTitle}>Chat bar</h2>
          <p className={styles.states}>Default · Disabled · Error</p>
          <div className={styles.stack} style={{ maxWidth: '640px' }}>
            <Panel className={styles.contentBox}>
              <div className={styles.row}>
                <SearchField label="Message" placeholder="Message the harness" />
                <Btn variant="chosen">Send</Btn>
              </div>
            </Panel>
            <Panel className={styles.contentBox}>
              <div className={styles.row}>
                <SearchField label="Message" placeholder="Sending…" disabled />
                <Btn disabled>Sending</Btn>
              </div>
            </Panel>
            <Panel className={styles.contentBox}>
              <div className={styles.row}>
                <SearchField label="Message" placeholder="Connection lost" />
                <Btn variant="danger">Retry</Btn>
              </div>
            </Panel>
          </div>
        </section>

        <section id="thinking-orb" className={styles.section}>
          <h2 className={styles.sectionTitle}>Thinking orb</h2>
          <p className={styles.states}>
            Idle · Thinking · Error · Hover: n/a · Loading: n/a · Empty: n/a
          </p>
          <div className={styles.row}>
            <div className={styles.cell}>
              <ThinkingOrb state="idle" size={40} ariaLabel="Idle" />
              <span className={styles.cap}>Idle</span>
            </div>
            <div className={styles.cell}>
              <ThinkingOrb state="thinking" size={40} ariaLabel="Thinking" />
              <span className={styles.cap}>Thinking</span>
            </div>
            <div className={styles.cell}>
              <ThinkingOrb state="alert" size={40} ariaLabel="Error" />
              <span className={styles.cap}>Error</span>
            </div>
          </div>
        </section>

        <section id="layout-engine" className={styles.section}>
          <h2 className={styles.sectionTitle}>Layout engine</h2>
          <p className={styles.states}>CSS Grid dense · Gridstack 14.1.1 · Empty: n/a · Error: n/a</p>
          <div className={styles.vDense}>
            <div className={`${styles.vDenseTile} ${styles.vSpan8}`}>
              <strong>Next class</strong>
              <div className={styles.cap}>Dense cell, 8 columns</div>
            </div>
            <div className={`${styles.vDenseTile} ${styles.vSpan4}`}>
              <strong>Rings</strong>
              <div className={styles.cap}>4 columns</div>
            </div>
            <div className={`${styles.vDenseTile} ${styles.vSpan4}`}>
              <strong>Due</strong>
              <div className={styles.cap}>Packs into the gap</div>
            </div>
            <div className={`${styles.vDenseTile} ${styles.vSpan8}`}>
              <strong>Watchlist</strong>
              <div className={styles.cap}>Fills the row</div>
            </div>
          </div>
          <div
            ref={gridRef}
            className="grid-stack"
            id="gallery-gridstack"
          >
            <div className="grid-stack-item" gs-x="0" gs-y="0" gs-w="6" gs-h="2">
              <div className={`grid-stack-item-content ${styles.gridItemContent}`}>Veta summary</div>
            </div>
            <div className="grid-stack-item" gs-x="6" gs-y="0" gs-w="3" gs-h="2">
              <div className={`grid-stack-item-content ${styles.gridItemContent}`}>Clock</div>
            </div>
            <div className="grid-stack-item" gs-x="9" gs-y="0" gs-w="3" gs-h="2">
              <div className={`grid-stack-item-content ${styles.gridItemContent}`}>Harnesses</div>
            </div>
          </div>
        </section>

        <section id="charts" className={styles.section}>
          <h2 className={styles.sectionTitle}>Charts</h2>
          <p className={styles.states}>
            Line · Area · Bar · Bullet · Heatmap · Rings · Each has a text summary
          </p>
          <div className={styles.stack}>
            <Chart
              id="chart-line"
              spec={{
                kind: 'line',
                label: 'Weight',
                unit: 'kg',
                times: TIMES,
                values: [72.4, 72.1, null, 71.8, 71.6, 71.9, 71.4],
                digits: 1,
              }}
            />
            <Chart
              id="chart-area"
              spec={{
                kind: 'line',
                label: 'Move',
                unit: 'kcal',
                area: true,
                times: TIMES,
                values: [420, 510, 380, null, 640, 590, 610],
              }}
            />
            <Chart
              id="chart-bar"
              spec={{
                kind: 'bar',
                label: 'Study minutes',
                unit: 'min',
                labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
                values: [40, 55, null, 20, 70, 15, 0],
              }}
            />
            <Chart
              id="chart-bullet"
              spec={{ kind: 'bullet', label: 'Protein', value: 92, target: 140, unit: 'g' }}
            />
            <Chart
              id="chart-heat"
              spec={{
                kind: 'heatmap',
                label: '35-day consistency',
                rows: 5,
                cols: 7,
                values: [
                  1, 2, 0, null, 3, 2, 1, 2, 2, 1, 0, 3, null, 2, 1, 1, 2, 3, 2, 0, 1, 0, 2, 1,
                  null, 3, 2, 1, 0, 2, 3, 1, 2, 0, 1,
                ],
              }}
            />
            <Chart
              id="chart-rings"
              spec={{
                kind: 'rings',
                rings: [
                  { label: 'Move', value: 420, goal: 600, unit: 'kcal' },
                  { label: 'Exercise', value: 22, goal: 30, unit: 'min' },
                  { label: 'Stand', value: 8, goal: 12, unit: 'hr' },
                ],
              }}
            />
          </div>
          <V5Charts />
        </section>

        <section id="harness-orbs" className={styles.section}>
          <h2 className={styles.sectionTitle}>Harness orbs</h2>
          <p className={styles.states}>
            Working · Idle · Attention · Offline · {HARNESS_TOTAL_COUNT} harnesses × 4 statuses · hover any sprite
          </p>
          <ol className={styles.cap}>
            <li>Working runs a busy loop; idle breathes and blinks; attention bounces; offline sleeps and dims</li>
            <li>Every sprite reacts to hover without changing its status</li>
            <li>Reduced motion freezes each sprite on one representative frame and pauses offscreen or hidden tabs</li>
          </ol>
          <div id="orb-gallery" className={styles.stack}>
            {ORB_STATES.map((state) => (
              <div key={state} className={styles.row} data-orb-state={state}>
                {HARNESS_SPECS.map((harness) => (
                  <div key={`${state}-${harness.id}`} className={styles.cell}>
                    <HarnessOrb harness={harness} status={state} size={64} />
                    <span className={styles.orbName}>{harness.name}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>

        <section id="p6b-stations" className={styles.section}>
          <h2 className={styles.sectionTitle}>P6b station states</h2>
          <p className={styles.states}>
            Gallery fixture only · unavailable · empty · denied · never shipped as station data
          </p>
          <div className={styles.stack}>
            <SourceLabel
              source="Gallery fixture"
              stateLabel="Fixture · read-only"
              region="gallery-fixture"
              testId="gallery-p6b-source"
              age="2026-12-16"
            />
            <div className={styles.cell} data-testid="gallery-p6b-fixture-data">
              <span className={styles.cap}>Sample fixture row (tests and gallery only)</span>
              <strong>School assignment example · CHEM-107 · due Friday</strong>
            </div>
            <div className={styles.row}>
              <StationStateView
                state="unavailable"
                source="Brightspace via MCPHub"
                stateLabel="Unavailable · not connected"
                region="gallery-unavailable"
                testId="gallery-p6b-state-unavailable"
                body="Brightspace via MCPHub is not connected in this build. No assignments, calendar, or course data are shown."
              />
              <StationStateView
                state="empty"
                source="Example fixture · no source connected"
                stateLabel="Simulated empty · no read transport"
                region="gallery-empty"
                testId="gallery-p6b-state-empty"
                body="Simulated example empty state. No read transport exists in this build, so no broker returned data."
              />
              <StationStateView
                state="denied"
                source="Example fixture · no source connected"
                stateLabel="Simulated denied · no read transport"
                region="gallery-denied"
                testId="gallery-p6b-state-denied"
                body="Simulated example denied state. No read transport exists in this build, so no source denied this read. No cached fallback is shown."
              />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
