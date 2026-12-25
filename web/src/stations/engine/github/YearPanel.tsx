import { useMemo, type SyntheticEvent } from 'react';
import { pressAction } from '../../../actions/namedActions';
import { BigNumber, Heatgrid, type HeatDay } from '../../../components/deck';
import { Btn, Meta, Segments } from '../../../components/kit/kit';
import { shortRepo, type DeckData, type DeckDay, type Who } from './deckModel';
import styles from './panels.module.css';

export type YearWho = 'total' | Who;

const DAY = 86_400_000;

/**
 * The day under the cursor of the Heatgrid. That part has no callback for a press, but its field says where
 * the cursor is: row times columns, Monday at the top, the first week at the left.
 */
export function dayUnder(field: Element | null, first: string | undefined): string | null {
  const now = Number(field?.getAttribute('aria-valuenow'));
  const columns = (Number(field?.getAttribute('aria-valuemax')) + 1) / 7;
  if (!field || !first || !Number.isInteger(columns) || columns < 1 || Number.isNaN(now)) return null;
  const start = Math.round(Date.parse(`${first}T00:00:00Z`) / DAY);
  const monday = start - ((((start + 3) % 7) + 7) % 7);
  const day = monday + (now % columns) * 7 + Math.floor(now / columns);
  return new Date(day * DAY).toISOString().slice(0, 10);
}

const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const dayName = (date: string) => DATE.format(new Date(`${date}T00:00:00Z`));

/** A source that knows only the last days still gets a whole year, so that the gap is seen and not guessed. */
export function wholeYear(days: readonly HeatDay[]): HeatDay[] {
  const first = days[0] ? Date.parse(`${days[0].date}T00:00:00Z`) : NaN;
  if (Number.isNaN(first) || days.length >= 365) return [...days];
  const missing = 365 - days.length;
  return [
    ...Array.from({ length: missing }, (_, i): HeatDay => ({ date: new Date(first - (missing - i) * DAY).toISOString().slice(0, 10), value: null })),
    ...days,
  ];
}

/** The sum, or null as soon as a day is not known. */
const sum = (days: readonly HeatDay[]) =>
  days.reduce<number | null>((all, day) => (all === null || day.value === null ? null : all + day.value), 0);

export function YearPanel({
  data,
  repo,
  who,
  day,
}: {
  data: NonNullable<DeckData['year']['data']>;
  repo: string;
  who: YearWho;
  day: string | null;
}) {
  const chosen: DeckDay[] | null = repo === 'all' ? data.days : (data.byRepo.find((one) => one.repo === repo)?.days ?? null);
  const days = useMemo<HeatDay[]>(
    () => (chosen ?? []).map((one) => ({ date: one.date, value: one[who] })),
    [chosen, who],
  );
  const year = useMemo(() => wholeYear(days), [days]);
  const split = data.byRepo.length > 0;
  const total = sum(days);
  const at = day ? chosen?.find((one) => one.date === day) : undefined;
  const press = (event: SyntheticEvent<HTMLElement>) => {
    const field = event.currentTarget.querySelector('[role="slider"]');
    if (!field?.contains(event.target as Node)) return;
    const date = dayUnder(field, year[0]?.date);
    if (date) pressAction('github.day', date === day ? '' : date);
  };
  return (
    <div className={styles.year} data-known={chosen !== null}>
      <div
        className={styles.calendar}
        onClick={press}
        onKeyDown={(event) => {
          if (event.key === 'Enter') press(event);
        }}
      >
        {chosen ? (
          <Heatgrid kind="calendar" label="Commits by day" days={year} unit="commits" />
        ) : (
          <Meta>{split ? 'The sum of all repositories is not known. Choose one repository.' : 'The commits by day are not known.'}</Meta>
        )}
      </div>
      <div className={styles.yearSide}>
        {split ? (
          <>
            <div className={styles.yearRepos}>
              <Segments<string>
                ariaLabel="Repository of the year"
                value={repo}
                onSelect={(value) => pressAction('github.yearRepo', value)}
                options={[{ value: 'all', label: 'All' }, ...data.byRepo.map((one) => ({ value: one.repo, label: shortRepo(one.repo) }))]}
              />
            </div>
            <Segments<YearWho>
              ariaLabel="Who wrote it"
              value={who}
              onSelect={(value) => pressAction('github.yearWho', value)}
              options={[
                { value: 'total', label: 'Everyone' },
                { value: 'person', label: 'People' },
                { value: 'agent', label: 'Agents' },
              ]}
            />
          </>
        ) : null}
        {day ? (
          <>
            <BigNumber label={dayName(day)} value={at?.[who] ?? null} unit="commits" />
            {at && at.person !== null && at.agent !== null ? (
              <Meta>{`${at.person} by people · ${at.agent} by agents`}</Meta>
            ) : null}
            <Btn onClick={() => pressAction('github.day', '')} data-action="github.day">
              Clear the day
            </Btn>
          </>
        ) : chosen ? (
          <>
            <BigNumber label={`In ${days.length} days`} value={total} unit="commits" />
            <Meta>Press a day to filter the commits by it.</Meta>
          </>
        ) : null}
      </div>
    </div>
  );
}
