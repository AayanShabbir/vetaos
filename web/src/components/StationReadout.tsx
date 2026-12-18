import type { ReactNode } from 'react';
import { useStation } from '../shell/useStation';
import styles from './StationReadout.module.css';

export type StationReadState = 'unavailable' | 'denied' | 'empty' | 'local';
export type StationDataState = Exclude<StationReadState, 'local'>;

export interface StationTabSpec {
  id: string;
  label: string;
}

export interface StationPageProps {
  station: 'school' | 'fitness' | 'money' | 'knowledge' | 'settings';
  title: string;
  lede: string;
  tabs: readonly StationTabSpec[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  readState: StationReadState;
  children: ReactNode;
}

export interface SourceLabelProps {
  source: string;
  stateLabel: string;
  region: string;
  testId: string;
  age?: string | null;
}

export interface StationStateViewProps {
  state: StationDataState;
  source: string;
  stateLabel: string;
  region: string;
  testId: string;
  body: string;
}

export interface StationRegionProps {
  title: string;
  description?: string;
  children: ReactNode;
}

/** Resolves the read state from an explicit prop, a test URL override, or the honest default. */
export function resolveStationReadState(
  prop?: StationReadState,
  fallback: StationReadState = 'unavailable',
): StationReadState {
  if (prop) return prop;
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('readState');
    if (raw === 'denied' || raw === 'empty' || raw === 'unavailable' || raw === 'local') {
      return raw;
    }
  }
  return fallback;
}

export function stationStateLabel(state: StationReadState, unavailableLabel = 'Unavailable · not connected'): string {
  if (state === 'denied') return 'Access denied';
  if (state === 'empty') return 'Empty';
  if (state === 'local') return 'Local';
  return unavailableLabel;
}

export function StationPage({
  station,
  title,
  lede,
  tabs,
  activeTab,
  onSelectTab,
  readState,
  children,
}: StationPageProps) {
  const { leaveStation } = useStation();
  return (
    <section
      className={styles.station}
      data-testid={`${station}-station`}
      data-p6b-station={station}
      data-station-state={readState}
      aria-label={title}
    >
      <header className={styles.header}>
        <button
          type="button"
          className={styles.back}
          data-testid={`${station}-back`}
          aria-label="Back"
          onClick={leaveStation}
        >
          <span aria-hidden="true">←</span>
          <span>Back</span>
        </button>
        <div className={styles.headingBlock}>
          <h1 className={styles.title} data-testid={`${station}-title`}>
            {title}
          </h1>
          <p className={styles.lede}>{lede}</p>
        </div>
      </header>

      <div className={styles.tabs} role="tablist" aria-label={`${title} sections`} data-testid={`${station}-tabs`}>
        {tabs.map((tab) => {
          const selected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className={styles.tab}
              data-testid={`${station}-tab-${tab.id}`}
              aria-selected={selected ? 'true' : 'false'}
              onClick={() => onSelectTab(tab.id)}
            >
              <span data-testid={`menubar-word-${tab.id}`} aria-pressed={selected ? 'true' : 'false'}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className={styles.body} data-testid={`${station}-body`}>
        {children}
      </div>
    </section>
  );
}

export function StationRegion({ title, description, children }: StationRegionProps) {
  return (
    <section className={styles.region} aria-label={title}>
      <div className={styles.regionHead}>
        <h2 className={styles.regionTitle}>{title}</h2>
        {description ? <p className={styles.regionDescription}>{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function SourceLabel({ source, stateLabel, region, testId, age = '—' }: SourceLabelProps) {
  return (
    <p
      className={styles.sourceLabel}
      data-testid={testId}
      data-region={region}
      data-source={source}
      data-state={stateLabel}
    >
      {age === null ? `${source} · ${stateLabel}` : `${source} · ${stateLabel} · as of ${age}`}
    </p>
  );
}

export function StationStateView({
  state,
  source,
  stateLabel,
  region,
  testId,
  body,
}: StationStateViewProps) {
  const heading = state === 'denied' ? 'Access denied' : state === 'empty' ? 'Empty' : 'Unavailable';
  const sourceTestId = testId.endsWith('-state')
    ? `${testId.slice(0, -'-state'.length)}-source`
    : `${testId}-source`;
  return (
    <div
      className={styles.stateCard}
      data-testid={testId}
      data-state={state}
      role={state === 'denied' ? 'alert' : 'status'}
    >
      <span className={styles.stateMark} aria-hidden="true">
        {state === 'denied' ? '⊘' : state === 'empty' ? '○' : '▲'}
      </span>
      <div className={styles.stateCopy}>
        <h3 className={styles.stateTitle}>{heading}</h3>
        <p className={styles.stateBody}>{body}</p>
        <SourceLabel
          source={source}
          stateLabel={stateLabel}
          region={region}
          testId={sourceTestId}
        />
      </div>
    </div>
  );
}
