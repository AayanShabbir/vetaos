import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel } from '../../../components/deck';
import { Btn, Meta, Segments, StateChip } from '../../../components/kit/kit';
import {
  clearDefaults,
  defaultRequest,
  harnessLabel,
  hasDefaults,
  MACHINE_INFO,
  MINUTES_CODE,
  MINUTES_MAX,
  MINUTES_MIN,
  readDefaults,
  writeDefaults,
  type LimitFact,
  type MachineId,
  type RequestDefaults,
} from './systemData';
import styles from './SystemLimits.module.css';

const percent = (value: number, min: number, max: number) => `${(((value - min) / (max - min)) * 100).toFixed(3)}%`;

/** A slider that can be moved: a real range input in the look of the deck. */
function Slider({
  id,
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className={styles.slider}>
      <input
        id={id}
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--at': percent(value, min, max) } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <div className={styles.ends} aria-hidden="true">
        <span>{min}</span>
        <span>{max}</span>
      </div>
    </div>
  );
}

/** The file and the code of a limit, for the tip of its row. */
const tipOf = (limit: LimitFact) => `${limit.file}: ${limit.code.join(' · ')}`;

const Source = ({ limit }: { limit: LimitFact }) => (
  <span className={styles.source}>
    <span>{limit.file.split('/').pop()}</span>
    <code>{limit.code.join(' · ')}</code>
  </span>
);

/** The allowed range of a limit, with nothing to move: each request brings its own number. */
function RangeRow({ limit }: { limit: LimitFact & { kind: 'range' } }) {
  return (
    <li className={styles.range} title={tipOf(limit)} data-kind="range">
      <span className={styles.name}>{limit.label}</span>
      <span className={styles.value}>
        {`${limit.min}–${limit.max} ${limit.unit}`}
      </span>
      <span className={styles.rail} aria-hidden="true" />
      <Source limit={limit} />
    </li>
  );
}

export function SystemLimitsCard({ machine }: { machine: MachineId }) {
  const info = MACHINE_INFO[machine];
  const rows: ReactNode[] = info.limits.map((limit) => {
    if (limit.kind === 'range') return <RangeRow key={limit.label} limit={limit} />;
    return (
      <li key={limit.label} className={styles.fixed} title={tipOf(limit)} data-kind="fixed">
        <span className={styles.name}>{limit.label}</span>
        <span className={styles.value}>
          {limit.unread ? <span className={styles.unread}>{limit.unread} · </span> : null}
          {limit.value}
        </span>
        <Source limit={limit} />
      </li>
    );
  });
  return (
    <Panel
      id="system-limits"
      title="Limits"
      source={{ state: 'stale', asOf: null, reason: `${info.limitsIntro} Read-only copy.` }}
    >
      <ul id="system-limits-list" className={styles.limits}>
        {rows}
      </ul>
    </Panel>
  );
}

export function SystemDefaultsCard({ machine }: { machine: MachineId }) {
  const info = MACHINE_INFO[machine];
  const [stored, setStored] = useState<RequestDefaults>(() => readDefaults(machine));
  const [draft, setDraft] = useState(() => String(stored.minutes));
  const [readAt, setReadAt] = useState(() => new Date().toISOString());
  const [kept, setKept] = useState<'saved' | 'built-in' | 'lost'>(() => (hasDefaults(machine) ? 'saved' : 'built-in'));

  const save = (next: RequestDefaults) => {
    setStored(next);
    setReadAt(new Date().toISOString());
    setKept(writeDefaults(machine, next) ? 'saved' : 'lost');
  };

  const onMinutesChange = (raw: string) => {
    setDraft(raw);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= MINUTES_MIN && parsed <= MINUTES_MAX) {
      save({ harness: stored.harness, minutes: parsed });
    }
  };

  const commitMinutes = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const minutes = Number.isFinite(parsed) ? Math.min(MINUTES_MAX, Math.max(MINUTES_MIN, parsed)) : stored.minutes;
    setDraft(String(minutes));
    if (minutes !== stored.minutes) save({ harness: stored.harness, minutes });
  };

  const reset = useMemo<NamedAction>(
    () => ({
      name: 'system.resetDefaults',
      label: () => `Set the request defaults for ${MACHINE_INFO[machine].label} back`,
      run: () => {
        clearDefaults(machine);
        const next = defaultRequest(machine);
        setStored(next);
        setDraft(String(next.minutes));
        setReadAt(new Date().toISOString());
        setKept('built-in');
      },
    }),
    [machine],
  );
  useEffect(() => registerActions([reset]), [reset]);

  return (
    <Panel id="system-request-defaults" title="Request defaults" source={{ state: 'live', asOf: readAt }}>
      <div className={styles.defaults}>
        <Segments
          ariaLabel={`Preferred harness for ${info.label}`}
          value={stored.harness}
          onSelect={(harness) => save({ harness, minutes: stored.minutes })}
          options={info.harnessIds.map((id) => ({ value: id, label: harnessLabel(id), id: `system-default-harness-${id}` }))}
        />
        <div className={styles.minutes} title={MINUTES_CODE}>
          <label className={styles.name} htmlFor="system-budget-minutes">
            Minutes
          </label>
          <Slider
            id="system-budget-slider"
            label={`Minutes for ${info.label}, slider`}
            value={stored.minutes}
            min={MINUTES_MIN}
            max={MINUTES_MAX}
            step={5}
            onChange={(minutes) => onMinutesChange(String(minutes))}
          />
          <input
            id="system-budget-minutes"
            className={styles.input}
            type="number"
            min={MINUTES_MIN}
            max={MINUTES_MAX}
            step={5}
            aria-label={`Minute budget for ${info.label}`}
            value={draft}
            onChange={(event) => onMinutesChange(event.target.value)}
            onBlur={(event) => commitMinutes(event.target.value)}
          />
        </div>
        <div className={styles.foot}>
          <Meta>
            <span id="system-defaults-note">
              {kept === 'lost' ? (
                <StateChip tone="wait">Not saved: this window cannot store it</StateChip>
              ) : kept === 'saved' ? (
                'Saved on this device only'
              ) : (
                'Built-in values, nothing saved'
              )}
            </span>
            <br />
            The request form does not read this yet
          </Meta>
          <Btn id="system-defaults-reset" variant="quiet" action={reset}>
            Reset
          </Btn>
        </div>
      </div>
    </Panel>
  );
}
