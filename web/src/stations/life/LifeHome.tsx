import { useDomains } from '../../data/domainsStore';
import { useLedger } from '../../ledger/ledgerStore';
import { useStation } from '../../shell';
import { buildLifeStations, formatSavedClock, summarizeSchoolHome } from './lifeHomeModel';
import styles from './LifeHome.module.css';

export function LifeHome({ now }: { now: Date }) {
  const { schoolDueItems } = useDomains();
  const { ledgerReadStatus, ledgerResult } = useLedger();
  const {
    draft,
    draftSavedAt,
    draftCaret,
    draftLength,
    setDraft,
    selectStation,
    toggleAthena,
    openCommandPalette,
  } = useStation();

  const school = summarizeSchoolHome(schoolDueItems, now);
  const stations = buildLifeStations({
    school,
    ledgerStatus: ledgerReadStatus,
    ledgerResult,
  });
  const savedLabel = draftSavedAt
    ? `Session position: cursor ${draftCaret} of ${draftLength} · edited ${formatSavedClock(draftSavedAt)} · not saved across reloads`
    : 'Session position: empty · not saved across reloads';

  return (
    <section className={styles.home} data-testid="life-home" aria-labelledby="life-home-title">
      <header className={styles.head}>
        <div>
          <h1 id="life-home-title" className={styles.title}>
            Life
          </h1>
          <p className={styles.subtitle}>Sun home · one next action · Today, Week, Goals</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.action} onClick={openCommandPalette}>
            Command ⌘K
          </button>
          <button type="button" className={styles.action} onClick={toggleAthena}>
            Veta
          </button>
          <span className={styles.chip}>Example data</span>
        </div>
      </header>

      <section className={styles.section} aria-labelledby="life-home-next-title">
        <h2 id="life-home-next-title" className={styles.h2}>
          Next action
        </h2>
        <h3 className={styles.nextTitle}>{school.headline}</h3>
        <p className={styles.why}>{`Why: ${school.why}`}</p>
        <button
          type="button"
          className={styles.cta}
          data-testid="life-open-school-board"
          onClick={() =>
            selectStation('school', {
              returnFocusSelector: '[data-testid="life-open-school-board"]',
            })
          }
        >
          Open School board
        </button>
        <p className={styles.caption}>Opens School on Mars. Selecting work never submits it.</p>
      </section>

      <section className={styles.section} aria-labelledby="life-home-stations-title">
        <h2 id="life-home-stations-title" className={styles.h2}>
          Stations
        </h2>
        <h3 className={styles.h3}>Direct planet entry</h3>
        <div className={styles.stationList}>
          {stations.map((station) => (
            <button
              key={station.id}
              type="button"
              className={styles.station}
              data-life-station={station.id}
              data-life-id={`home-station-${station.id}`}
              data-testid={`life-home-station-${station.id}`}
              onClick={() =>
                selectStation(
                  station.id,
                  station.id === 'engine' ? { subTab: 'orbital' } : undefined,
                )
              }
            >
              <span className={styles.stationNum}>{station.number}</span>
              <span className={styles.stationBody}>
                <span className={styles.stationLabel} data-life-station-label>
                  {station.label}
                </span>
                <span className={styles.stationMeta}>{station.meta}</span>
              </span>
              <span className={styles.stationRight}>{station.right}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="life-home-draft-title">
        <div className={styles.draftHead}>
          <h2 id="life-home-draft-title" className={styles.h2}>
            Draft
          </h2>
          <span className={styles.draftChip}>Never submits</span>
        </div>
        <input
          id="life-shared-draft"
          className={styles.draftInput}
          type="text"
          aria-label="Shared draft"
          placeholder="Type a command or ask Veta"
          autoComplete="off"
          value={draft}
          onChange={(event) =>
            setDraft(
              event.target.value,
              event.target.selectionStart ?? event.target.value.length,
            )
          }
        />
        <h3 className={styles.srOnly}>Session position</h3>
        <p className={styles.draftMeta}>{savedLabel}</p>
        <p className={styles.draftNote}>
          One draft for Veta, held in memory until reload. Command palette stays a command search. Draft never submits.
        </p>
      </section>
    </section>
  );
}
