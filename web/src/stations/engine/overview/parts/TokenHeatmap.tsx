import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Btn, Empty, Meta, Panel, Segments } from '../../../../components/kit/kit';
import { HARNESS_SPECS, canonicalHarnessName } from '../../../../data/harnesses';
import { DEMO_SNAPSHOT } from '../../../../data/savant';
import { latest, noDataReason, useEngineData } from '../../../../requests/useEngineData';
import type { UsageDaily } from '../../../../requests/requestContract';
import type { createRequestAdapter } from '../../../../requests/requestAdapter';
import { HISTORY_DAYS, historyDate, tokenHistory } from '../overviewSample';
import styles from './TokenHeatmap.module.css';
import { hued, seconds } from './hued';

type Mode = 'daily' | 'weekly' | 'cumulative';
type By = 'harness' | 'model';

interface Group {
  name: string;
  harness: string;
  days: number[];
  /** Engine data only: day indexes with a run, and with a run whose count is missing. */
  ran?: Set<number>;
  missing?: Set<number>;
  /** Engine data only: did any run report a count, and how many runs did not. */
  counted?: boolean;
  unreported?: number;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Values are in thousands. */
const tokens = (thousands: number) =>
  thousands >= 1e6
    ? `${(thousands / 1e6).toFixed(1)}B`
    : thousands >= 1000
      ? `${(thousands / 1000).toFixed(1)}M`
      : thousands >= 1 || thousands === 0
        ? `${Math.round(thousands)}K`
        : `${Math.round(thousands * 1000)}`;

const readUsage = (adapter: ReturnType<typeof createRequestAdapter>) => adapter.usage(HISTORY_DAYS);

/** The Engine's daily totals as one row of days per tool or model. Unreported counts add nothing. */
function engineGroups(data: UsageDaily, by: By): Group[] {
  const end = Date.parse(`${data.to}T00:00:00Z`);
  const groups = new Map<string, Group>();
  for (const total of data.totals) {
    const index = HISTORY_DAYS - 1 - Math.round((end - Date.parse(`${total.day}T00:00:00Z`)) / 86_400_000);
    if (!(index >= 0 && index < HISTORY_DAYS)) continue;
    const spec = HARNESS_SPECS.find((s) => s.name === canonicalHarnessName(total.harness));
    const name = by === 'harness' ? (spec?.name ?? total.harness) : (total.model ?? 'Model not known');
    const group = groups.get(name) ?? {
      name,
      harness: spec?.id ?? total.harness,
      days: Array.from({ length: HISTORY_DAYS }, () => 0),
      ran: new Set<number>(),
      missing: new Set<number>(),
      counted: false,
      unreported: 0,
    };
    group.days[index]! += ((total.tokens_in.known ?? 0) + (total.tokens_out.known ?? 0)) / 1000;
    if (total.runs > 0) group.ran!.add(index);
    if (total.tokens_in.unknown_runs || total.tokens_out.unknown_runs) group.missing!.add(index);
    group.counted ||= total.tokens_in.known !== null || total.tokens_out.known !== null;
    group.unreported! += Math.max(total.tokens_in.unknown_runs, total.tokens_out.unknown_runs);
    groups.set(name, group);
  }
  return [...groups.values()].sort((a, b) => sum(b.days) - sum(a.days));
}

function streaks(days: readonly number[]) {
  let longest = 0;
  let run = 0;
  for (const value of days) {
    run = value > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { longest, current: run };
}

function groupsBy(by: By): Group[] {
  const groups = new Map<string, Group>();
  for (const spec of HARNESS_SPECS) {
    const name = by === 'harness' ? spec.name : spec.model;
    const days = tokenHistory(spec.id);
    const group = groups.get(name);
    if (group) group.days = group.days.map((value, i) => value + days[i]!);
    else groups.set(name, { name, harness: spec.id, days });
  }
  return [...groups.values()].filter((g) => sum(g.days) > 0).sort((a, b) => sum(b.days) - sum(a.days));
}

/** A year of days as squares. Weekly and Cumulative stack each week's column from the bottom. */
function cellValues(days: readonly number[], mode: Mode): number[] {
  if (mode === 'daily') {
    const top = Math.max(1, ...days);
    return days.map((value) => (value ? Math.ceil((value / top) * 4) : 0));
  }
  const weeks: number[] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(sum(days.slice(i, i + 7)));
  if (mode === 'cumulative') for (let i = 1; i < weeks.length; i += 1) weeks[i]! += weeks[i - 1]!;
  const top = Math.max(1, ...weeks);
  return days.map((_, i) => {
    const share = weeks[Math.floor(i / 7)]! / top;
    return 6 - (i % 7) < Math.round(share * 7) ? Math.max(1, Math.ceil(share * 4)) : 0;
  });
}

export function TokenHeatmap({
  className,
  switcher,
  detail,
}: {
  className?: string;
  switcher?: ReactNode;
  /** Adds each row's year total where the panel has the height for it. */
  detail?: boolean;
}) {
  const [mode, setMode] = useState<Mode>('daily');
  const [by, setBy] = useState<By>('harness');
  const [picked, setPicked] = useState<string | null>(null);
  const [day, setDay] = useState<number | null>(null);

  // In the desktop app only the Engine's numbers are shown, never the sample.
  const { desktop, read } = useEngineData(readUsage);
  const snapshot = latest(read);
  const usage = snapshot?.data ?? null;
  const groups = useMemo(() => (desktop ? (usage ? engineGroups(usage, by) : []) : groupsBy(by)), [desktop, usage, by]);
  const end = usage ? Date.parse(`${usage.to}T00:00:00Z`) : undefined;
  const dayOf = (index: number) => historyDate(index, end);
  const chosen = groups.find((g) => g.name === picked) ?? null;
  const series = useMemo(
    () => chosen?.days ?? Array.from({ length: HISTORY_DAYS }, (_, i) => sum(groups.map((g) => g.days[i]!))),
    [chosen, groups],
  );
  const levels = useMemo(() => cellValues(series, mode), [series, mode]);
  const shown = chosen ? [chosen] : groups;
  const missing = (i: number) => shown.some((g) => g.missing?.has(i));
  // An amount with a missing count is a floor, and a day with only missing counts is not zero.
  const dayText = (i: number) =>
    !missing(i) ? tokens(series[i]!) : series[i] ? `at least ${tokens(series[i]!)}` : 'not known';
  // With Engine data a day counts toward a streak when it had a run, reported or not.
  const streak = streaks(desktop ? series.map((_, i) => Number(shown.some((g) => g.ran?.has(i)))) : series);
  const longestTask = DEMO_SNAPSHOT.tasks.reduce((a, b) => (seconds(b.elapsed) > seconds(a.elapsed) ? b : a));
  const unreported = sum(shown.map((g) => g.unreported ?? 0));
  // Runs exist but none reported a count: nothing below may read as zero. Both follow the filter.
  const noCounts = !!usage && shown.length > 0 && shown.every((g) => !g.counted);
  const counted = (value: string) => (noCounts ? 'Not known' : unreported ? `At least ${value}` : value);
  const longestRun = usage?.longest_run_seconds == null ? null : Math.round(usage.longest_run_seconds);
  const stats = [
    [desktop ? `Tokens, ${HISTORY_DAYS} days` : 'Lifetime tokens', counted(tokens(sum(series)))],
    ['Peak tokens', counted(tokens(Math.max(0, ...series)))],
    [
      desktop ? 'Longest run' : 'Longest task',
      desktop
        ? longestRun === null
          ? 'Not known'
          : `${Math.floor(longestRun / 60)}m ${longestRun % 60}s`
        : longestTask.elapsed,
    ],
    ['Longest streak', `${streak.longest} days`],
    ['Current streak', `${streak.current} days`],
  ] as const;
  // A month is named over the week that holds its first day: the week whose last day is in it.
  const monthEnding = (week: number) => dayOf(Math.min(week * 7 + 6, HISTORY_DAYS - 1)).month;
  const months = Array.from({ length: Math.ceil(HISTORY_DAYS / 7) }, (_, week) =>
    week > 0 && monthEnding(week - 1) !== monthEnding(week) ? monthEnding(week) : '',
  );

  useEffect(() => {
    if (day === null) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setDay(null);
    };
    // Capture so Escape closes the split before the shell leaves Engine.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [day]);

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const from = Number((event.target as HTMLElement).dataset.day ?? HISTORY_DAYS - 1);
    const next = Math.min(HISTORY_DAYS - 1, Math.max(0, from + step));
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus();
  };

  const split =
    day === null
      ? []
      : groups.map((g) => ({ ...g, value: g.days[day]! })).filter((g) => g.value > 0);
  const total = sum(split.map((s) => s.value));
  const arcs = split.map((part, i) => ({
    ...part,
    share: (part.value / total) * 100,
    from: (sum(split.slice(0, i).map((s) => s.value)) / total) * 100,
  }));

  if (desktop && !usage) {
    return (
      <Panel className={className} aria-label="Tokens per day" title="Tokens per day" actions={switcher}>
        <Empty title="Not known" loading={!read}>
          <p>{noDataReason(read)}</p>
        </Empty>
      </Panel>
    );
  }

  return (
    <Panel
      className={className}
      aria-label="Tokens per day"
      title="Tokens per day"
      actions={
        <div className={styles.headActions}>
          {switcher}
          <Segments<Mode>
            ariaLabel="Heatmap range"
            value={mode}
            onSelect={setMode}
            options={[
              { value: 'daily', label: 'Daily' },
              { value: 'weekly', label: 'Weekly' },
              { value: 'cumulative', label: 'Cumulative' },
            ]}
          />
        </div>
      }
    >
      {snapshot ? (
        <Meta>
          {`${snapshot.state === 'live' ? 'From the Engine' : `Old copy from ${snapshot.fetched_at}`}${unreported ? ` · counts missing for at least ${unreported} runs` : ''}`}
        </Meta>
      ) : null}
      <dl className={styles.stats}>
        {stats.map(([label, value]) => (
          <div key={label}>
            <dd>{value}</dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      <div className={styles.filters} role="group" aria-label="Filter tokens">
        <Segments<By>
          ariaLabel="Split tokens by"
          value={by}
          onSelect={(next) => {
            setBy(next);
            setPicked(null);
          }}
          options={[
            { value: 'harness', label: 'Harness' },
            { value: 'model', label: 'Model' },
          ]}
        />
        <Btn variant={picked === null ? 'chosen' : 'quiet'} aria-pressed={picked === null} onClick={() => setPicked(null)}>
          All
        </Btn>
        {groups.map((g) => (
          <Btn
            key={g.name}
            variant={picked === g.name ? 'chosen' : 'quiet'}
            aria-pressed={picked === g.name}
            onClick={() => setPicked(picked === g.name ? null : g.name)}
          >
            <span {...hued(g.harness, styles.swatch)} aria-hidden="true" />
            {g.name}
          </Btn>
        ))}
      </div>
      <div {...(chosen ? hued(chosen.harness, styles.year) : { className: styles.year })}>
        <div className={styles.grid} role="group" aria-label="Token activity, one square a day" onKeyDown={move}>
          {levels.map((level, i) => (
            <button
              key={i}
              type="button"
              className={styles.cell}
              data-level={level}
              data-day={i}
              data-unknown={missing(i) && !series[i] ? true : undefined}
              tabIndex={i === (day ?? HISTORY_DAYS - 1) ? 0 : -1}
              aria-label={`${dayOf(i).label}: ${dayText(i)} tokens`}
              title={`${dayOf(i).label} · ${dayText(i)}`}
              onClick={() => setDay(i)}
            />
          ))}
        </div>
        <div className={styles.months} aria-hidden="true">
          {months.map((month, week) => (
            <span key={week}>{month}</span>
          ))}
        </div>
        {day !== null ? (
          <div className={styles.split} role="dialog" aria-label={`Split for ${dayOf(day).label}`}>
            <svg className={styles.donut} viewBox="0 0 84 84" aria-hidden="true">
              {arcs.map((arc) => (
                <g key={arc.name} {...hued(arc.harness)}>
                  <circle
                    cx="42"
                    cy="42"
                    r="34"
                    pathLength="100"
                    strokeDasharray={`${arc.share} 100`}
                    strokeDashoffset={-arc.from}
                    transform="rotate(-90 42 42)"
                  />
                </g>
              ))}
              <text x="42" y="47" textAnchor="middle">
                {day !== null && missing(day) && !total ? '?' : tokens(total)}
              </text>
            </svg>
            <div>
              <strong>{dayOf(day).label}</strong>
              <ul>
                {split.map((s) => (
                  <li key={s.name}>
                    <span {...hued(s.harness, styles.swatch)} aria-hidden="true" />
                    {s.name} <b>{tokens(s.value)}</b>
                  </li>
                ))}
                {day !== null && missing(day) ? <li>Some counts were not reported.</li> : null}
                {split.length === 0 && !(day !== null && missing(day)) ? <li>Nothing this day.</li> : null}
              </ul>
            </div>
            <Btn variant="quiet" onClick={() => setDay(null)}>
              Close
            </Btn>
          </div>
        ) : null}
      </div>
      {detail ? (
        <ul className={styles.totals} aria-label={`Tokens in the last year by ${by}`}>
          {groups.map((g) => {
            const share = (sum(g.days) / Math.max(1e-9, sum(groups.map((other) => sum(other.days))))) * 100;
            return (
              <li key={g.name} {...hued(g.harness, styles.total)}>
                <span>{g.name}</span>
                <span className={styles.totalTrack} aria-hidden="true">
                  <span style={{ width: `${share}%` }} />
                </span>
                <span>{`${tokens(sum(g.days))} · ${Math.round(share)}%`}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </Panel>
  );
}
