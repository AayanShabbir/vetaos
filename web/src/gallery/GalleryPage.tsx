import { useEffect, useRef } from 'react';
import {
  Button,
  Card,
  Chart,
  GlassSurface,
  HarnessOrb,
  ListRow,
  StatusChip,
  ThinkingOrb,
} from '../components';
import chamferStyles from '../components/chamfer.module.css';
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
          <p className={styles.states}>
            Default · Hover · Focus · Loading · Error · Disabled shown · Empty: n/a
          </p>
          <div className={styles.row}>
            <div className={styles.cell}>
              <Button variant="primary" bright>
                Start session
              </Button>
              <span className={styles.cap}>Primary</span>
            </div>
            <div className={styles.cell}>
              <Button variant="secondary">Save draft</Button>
              <span className={styles.cap}>Secondary</span>
            </div>
            <div className={styles.cell}>
              <Button variant="ghost">Cancel</Button>
              <span className={styles.cap}>Ghost</span>
            </div>
            <div className={styles.cell}>
              <Button variant="primary" loading>
                Saving
              </Button>
              <span className={styles.cap}>Loading</span>
            </div>
            <div className={styles.cell}>
              <Button variant="secondary" error>
                Retry
              </Button>
              <span className={styles.cap}>Error</span>
            </div>
            <div className={styles.cell}>
              <Button variant="ghost" disabled>
                Unavailable
              </Button>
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
              <span className={chamferStyles.skeleton} style={{ width: '48px', height: '48px' }} />
            </div>
            <div className={styles.cell}>
              <span className={styles.cap}>Empty</span>
              <p className={chamferStyles.emptyNote}>No stations pinned.</p>
            </div>
            <div className={styles.cell}>
              <span className={styles.cap}>Error</span>
              <p className={chamferStyles.errorNote}>Stations did not load. Retry.</p>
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
              <div className={chamferStyles.skeleton} />
              <div className={chamferStyles.skeleton} style={{ width: '70%' }} />
            </div>
          </div>
        </section>

        <section id="athena-panel" className={styles.section}>
          <h2 className={styles.sectionTitle}>Veta panel</h2>
          <p className={styles.states}>Default · Focus · Loading · Empty · Error</p>
          <div className={styles.row}>
            <GlassSurface as="aside" variant="drawer" className={styles.contentBox} aria-label="Veta">
              <div className={styles.drawerHead}>
                <span>Veta</span>
                <StatusChip label="Life" />
              </div>
              <p className={styles.msg}>Two assignments are due before Friday.</p>
              <input
                className={`${styles.input} ${chamferStyles.chamfer} ${chamferStyles.chMd}`}
                type="text"
                placeholder="Ask about this station"
                aria-label="Message Veta"
              />
            </GlassSurface>
            <GlassSurface
              as="aside"
              variant="drawer"
              className={styles.contentBox}
              empty
              emptyText="No messages yet. Ask something about this station."
            />
            <GlassSurface
              as="aside"
              variant="drawer"
              className={styles.contentBox}
              error="Veta did not answer. Send it again."
            />
          </div>
        </section>

        <section id="glass-window" className={styles.section}>
          <h2 className={styles.sectionTitle}>Glass window</h2>
          <p className={styles.states}>
            Default · Hover: n/a · Selected: n/a · Loading: n/a · Empty · Error
          </p>
          <div className={styles.row}>
            <GlassSurface variant="window" className={styles.contentBox} style={{ width: '320px' }}>
              <div className={styles.tileLabel}>Today</div>
              <p className={styles.msg} style={{ marginTop: '8px' }}>
                Three things left before 6 pm. The hardest one is first.
              </p>
            </GlassSurface>
            <GlassSurface
              variant="window"
              className={styles.contentBox}
              style={{ width: '320px' }}
              empty
              emptyText="Nothing scheduled. Add the first block."
            />
            <GlassSurface
              variant="window"
              className={styles.contentBox}
              style={{ width: '320px' }}
              error="Could not load this window. Try again."
            />
          </div>
        </section>

        <section id="card" className={styles.section}>
          <h2 className={styles.sectionTitle}>Chamfered card</h2>
          <p className={styles.states}>Default · Hover · Selected · Loading · Empty · Error</p>
          <div className={styles.row}>
            <Card variant="card" className={styles.contentBox} style={{ width: '240px' }}>
              <div className={styles.tileLabel}>Readiness</div>
              <div className={styles.tileValue}>
                82<span className={styles.tileUnit}>%</span>
              </div>
            </Card>
            <Card variant="card" selected className={styles.contentBox} style={{ width: '240px' }}>
              <div className={styles.tileLabel}>Selected</div>
              <div className={styles.msg}>This card carries the outline.</div>
            </Card>
            <Card variant="card" loading className={styles.contentBox} style={{ width: '240px' }} />
            <Card variant="card" empty emptyText="No entries yet." className={styles.contentBox} style={{ width: '240px' }} />
            <Card
              variant="card"
              error="Failed to load. Retry."
              className={styles.contentBox}
              style={{ width: '240px' }}
            />
          </div>
        </section>

        <section id="list-row" className={styles.section}>
          <h2 className={styles.sectionTitle}>List row</h2>
          <p className={styles.states}>Default · Hover · Selected · Loading · Empty · Error</p>
          <div className={styles.stack} style={{ maxWidth: '640px' }}>
            <ListRow title="Morning review" meta="08:30" />
            <ListRow title="Deep work block" meta="10:00" selected />
            <ListRow loading />
            <ListRow empty emptyText="No rows match." />
            <ListRow error="This row failed to sync." />
          </div>
        </section>

        <section id="status-chip" className={styles.section}>
          <h2 className={styles.sectionTitle}>Status chip</h2>
          <p className={styles.states}>
            Working · Idle · Attention · Offline · Hover: n/a · Loading: n/a · Empty: n/a · Error:
            n/a
          </p>
          <div className={styles.row}>
            <StatusChip status="working" />
            <StatusChip status="idle" />
            <StatusChip status="attention" />
            <StatusChip status="offline" />
          </div>
        </section>

        <section id="selection" className={styles.section}>
          <h2 className={styles.sectionTitle}>Selection outline</h2>
          <p className={styles.states}>
            Default · Selected · Focus · Hover: n/a · Loading: n/a · Empty: n/a · Error: n/a
          </p>
          <div className={styles.row}>
            <Card variant="select" className={styles.contentBox} style={{ width: '200px' }}>
              <span>Resting</span>
            </Card>
            <Card variant="select" selected bright className={styles.contentBox} style={{ width: '200px' }}>
              <span>Selected</span>
            </Card>
          </div>
        </section>

        <section id="metric-tile" className={styles.section}>
          <h2 className={styles.sectionTitle}>Metric tile</h2>
          <p className={styles.states}>Default · Selected · Loading · Empty · Error · Hover: n/a</p>
          <div className={styles.row}>
            <Card variant="tile" className={styles.contentBox}>
              <div className={styles.tileLabel}>Sleep</div>
              <div className={`${styles.tileValue} num`}>7:42</div>
            </Card>
            <Card variant="tile" selected className={styles.contentBox}>
              <div className={styles.tileLabel}>Steps</div>
              <div className={`${styles.tileValue} num`}>8,431</div>
            </Card>
            <Card variant="tile" loading className={styles.contentBox} />
            <Card variant="tile" className={styles.contentBox}>
              <div className={styles.tileLabel}>Heart rate</div>
              <div className={`${styles.tileValue} num`}>—</div>
              <span className={styles.cap}>No reading yet</span>
            </Card>
            <Card variant="tile" className={styles.contentBox}>
              <div className={styles.tileLabel}>Weight</div>
              <p className={chamferStyles.errorNote}>Sensor offline</p>
            </Card>
          </div>
        </section>

        <section id="task-card" className={styles.section}>
          <h2 className={styles.sectionTitle}>Task card</h2>
          <p className={styles.states}>Default · Selected · Loading · Empty · Error · Hover: n/a</p>
          <div className={styles.row}>
            <Card variant="task" className={styles.contentBox} style={{ width: '280px' }}>
              <div className={styles.taskHead}>
                <span className={styles.course}>BIO 202</span>
                <StatusChip status="working" />
              </div>
              <div className={styles.taskTitle}>Lab report draft</div>
              <div className={styles.taskDue}>Due Fri · Essay</div>
            </Card>
            <Card variant="task" selected className={styles.contentBox} style={{ width: '280px' }}>
              <div className={styles.taskHead}>
                <span className={styles.course}>CS 301</span>
                <StatusChip status="attention" />
              </div>
              <div className={styles.taskTitle}>Problem set 4</div>
              <div className={styles.taskDue}>Due Mon · Problem set</div>
            </Card>
            <Card variant="task" loading className={styles.contentBox} style={{ width: '280px' }} />
            <Card variant="task" empty emptyText="No tasks this week." className={styles.contentBox} style={{ width: '280px' }} />
            <Card
              variant="task"
              error="Could not load tasks. Retry."
              className={styles.contentBox}
              style={{ width: '280px' }}
            />
          </div>
        </section>

        <section id="athena-drawer" className={styles.section}>
          <h2 className={styles.sectionTitle}>Veta drawer</h2>
          <p className={styles.states}>Default · Focus · Loading · Empty · Error · Hover: n/a</p>
          <div className={styles.row}>
            <GlassSurface as="aside" variant="drawer" className={styles.contentBox}>
              <div className={styles.drawerHead}>
                <ThinkingOrb state="idle" size={24} decorative />
                <span className={styles.contextLabel}>School</span>
              </div>
              <p className={styles.msg}>
                Two assignments are due before Friday. Want me to order them by weight?
              </p>
              <input
                className={`${styles.input} ${chamferStyles.chamfer} ${chamferStyles.chMd}`}
                type="text"
                placeholder="Ask about this station"
                aria-label="Message Veta"
              />
            </GlassSurface>
            <GlassSurface as="aside" variant="drawer" className={styles.contentBox}>
              <div className={styles.drawerHead}>
                <ThinkingOrb state="thinking" size={24} decorative />
                <span className={styles.contextLabel}>Thinking</span>
              </div>
              <div className={chamferStyles.skeleton} />
              <div className={chamferStyles.skeleton} style={{ width: '70%' }} />
            </GlassSurface>
            <GlassSurface as="aside" variant="drawer" className={styles.contentBox}>
              <p className={chamferStyles.emptyNote}>
                No messages yet. Ask something about this station.
              </p>
              <input
                className={`${styles.input} ${chamferStyles.chamfer} ${chamferStyles.chMd}`}
                type="text"
                placeholder="Ask about this station"
                aria-label="Message Veta"
              />
            </GlassSurface>
            <GlassSurface as="aside" variant="drawer" className={styles.contentBox}>
              <div className={styles.drawerHead}>
                <ThinkingOrb state="alert" size={24} decorative />
                <span className={styles.contextLabel}>Error</span>
              </div>
              <p className={chamferStyles.errorNote}>Veta did not answer. Send it again.</p>
              <input
                className={`${styles.input} ${chamferStyles.chamfer} ${chamferStyles.chMd}`}
                type="text"
                defaultValue="Order my assignments"
                aria-label="Message Veta"
              />
            </GlassSurface>
          </div>
        </section>

        <section id="chat-bar" className={styles.section}>
          <h2 className={styles.sectionTitle}>Chat bar</h2>
          <p className={styles.states}>Default · Focus · Loading · Error · Empty: n/a · Hover: n/a</p>
          <div className={styles.stack} style={{ maxWidth: '640px' }}>
            <form className={`${styles.chatBar} ${chamferStyles.chamfer} ${chamferStyles.chLg}`}>
              <input
                className={`${styles.input} ${chamferStyles.chamfer} ${chamferStyles.chMd}`}
                type="text"
                placeholder="Message the harness"
                aria-label="Message"
              />
              <Button variant="primary" bright type="button">
                Send
              </Button>
            </form>
            <form className={`${styles.chatBar} ${chamferStyles.chamfer} ${chamferStyles.chLg}`}>
              <input
                className={`${styles.input} ${chamferStyles.chamfer} ${chamferStyles.chMd}`}
                type="text"
                defaultValue="Sending…"
                disabled
                aria-label="Message"
              />
              <Button variant="primary" loading>
                Sending
              </Button>
            </form>
            <form className={`${styles.chatBar} ${chamferStyles.chamfer} ${chamferStyles.chLg}`}>
              <input
                className={`${styles.input} ${styles.inputError} ${chamferStyles.chamfer} ${chamferStyles.chMd}`}
                type="text"
                defaultValue="Connection lost"
                aria-label="Message"
              />
              <Button variant="secondary" error type="button">
                Retry
              </Button>
            </form>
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
