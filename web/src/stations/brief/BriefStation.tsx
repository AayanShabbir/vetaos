import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActionButton } from '../../actions/ActionButton';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Heatgrid, Panel, Truth, type Source } from '../../components/deck';
import { Btn, Segments, StateChip } from '../../components/kit/kit';
import { useAssemble, useMoves } from '../../motion';
import { placeName, plural, waited } from '../inbox/asks';
import { useGo } from '../inbox/useGo';
import { phaseAt, type Phase } from './brief';
import { dayAt, dayWords, DAY_FROM } from './day';
import { DayLoom } from './DayLoom';
import { SAMPLE_DAY, SAMPLE_DAY_SOURCE, SAMPLE_WEEKS } from './sampleDay';
import { useBrief } from './useBrief';
import { NEEDS_YOU, type Visit } from './visit';
import styles from './Brief.module.css';

const PHASES = [
  { value: 'morning', label: 'Morning' },
  { value: 'night', label: 'Night' },
] as const;
const MOST_CHANGES = 6;
const DAYS_BACK = SAMPLE_WEEKS.you.map((_, index) => `-${SAMPLE_WEEKS.you.length - index}`);
const WEEKS = [SAMPLE_WEEKS.you, SAMPLE_WEEKS.agents];
const WHO = ['You', 'Agents'];
/** What a visit keeps, for the first one, when there is nothing to compare yet. */
const KEPT = [
  { name: 'Inbox', text: 'what needs you, and how far each task is' },
  { name: 'GitHub', text: 'checks and reviews of each pull request' },
  { name: 'School', text: 'what is open and what is done' },
  { name: 'Life', text: 'what is open and what is done' },
];

const join = (...names: Array<string | undefined>) => names.filter(Boolean).join(' ');

/** One page over all modules, for the start and the end of the day. Rules only, no model. */
export function BriefStation({
  tools,
  at,
  last,
}: {
  tools?: ReactNode;
  /** The lab sets the clock and the last visit. */
  at?: Date;
  last?: Visit | null;
}) {
  const [choice, setChoice] = useState<Phase | null>(null);
  const { now, phase, brief, changes, partial, visit, sources, source } = useBrief(
    (time) => choice ?? phaseAt(time),
    at,
    last,
  );
  const go = useGo();
  const move = useAssemble('brief');
  const moves = useMoves();
  // Shortly after midnight the day that just ended is still the one to look at.
  const hours = now.getHours() + now.getMinutes() / 60;
  const over = hours < DAY_FROM - 2;
  const hour = over ? hours + 24 : hours;
  const day = useMemo(() => dayAt(SAMPLE_DAY, hour), [hour]);
  const { lines, left, first } = brief;

  const actions = useMemo(() => {
    const line = (id: string) => lines.find((item) => item.id === id);
    const change = (id: string) => changes?.list.find((item) => item.id === id);
    const block = (id: string) => day.find((item) => item.id === id);
    const gone = 'It is not on the Brief any more.';
    return {
      phase: {
        name: 'brief.phase',
        label: (to) => `Show the ${to} brief`,
        blocked: (to) =>
          to === 'morning' || to === 'night' ? null : 'There is a morning and a night brief.',
        run: (to) => setChoice(to as Phase),
      } satisfies NamedAction,
      first: {
        name: 'brief.first',
        label: () => (first ? `${first.button}: ${first.title}` : 'Open the first step'),
        blocked: () => (first ? null : 'No first step is suggested.'),
        run: () => first && go(first.place),
      } satisfies NamedAction,
      line: {
        name: 'brief.open',
        label: (id) => `Open the source of ${line(id)?.text ?? 'this line'}`,
        blocked: (id) => (line(id) ? null : gone),
        run: (id) => go(line(id)!.place),
      } satisfies NamedAction,
      change: {
        name: 'brief.openChange',
        label: (id) => `Open ${change(id)?.title ?? 'this change'}`,
        blocked: (id) => (change(id) ? null : gone),
        run: (id) => go(change(id)!.place),
      } satisfies NamedAction,
      block: {
        name: 'brief.openBlock',
        label: (id) => `Open where ${block(id)?.title ?? 'this'} belongs`,
        blocked: (id) => (block(id) ? null : gone),
        run: (id) => go(block(id)!.place),
      } satisfies NamedAction,
    };
  }, [lines, changes, day, first, go]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);

  const age = visit ? waited(visit.at, now.getTime()) : null;
  const changeSource: Source = visit
    ? { state: source.state, asOf: source.asOf }
    : {
        state: 'unknown',
        asOf: null,
        reason:
          'No earlier visit is known on this device. From the next one on, changes are listed here.',
      };
  const shown = changes?.list.slice(0, MOST_CHANGES) ?? [];
  const more = (changes?.list.length ?? 0) - shown.length;
  const [hero, matters, changed, history, read] = [0, 1, 2, 3, 4].map((index) => move(index));
  return (
    <section className={styles.screen} data-testid="brief-station" data-phase={phase}>
      <header className={styles.head}>
        <h1>
          Brief{' '}
          <span>
            {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
          </span>
        </h1>
        <div className={styles.tools}>
          {tools}
          <Segments
            ariaLabel="Which brief"
            options={PHASES}
            value={phase}
            onSelect={actions.phase.run}
          />
        </div>
      </header>

      <section className={styles.first} aria-label="Suggested first step" data-testid="brief-first">
        {first ? (
          <>
            <Btn variant="chosen" action={actions.first} className={styles.go}>
              {first.button}
            </Btn>
            <div>
              <h2>
                <span>Start with</span> {first.title}
              </h2>
              <p>{first.reason}</p>
            </div>
            <Truth source={{ state: first.state, asOf: first.asOf }} />
          </>
        ) : (
          <div>
            <h2>No first step to suggest</h2>
            <p>
              {source.reason ??
                'Nothing holds other work, nothing is due and nothing is late in what was read.'}
            </p>
          </div>
        )}
      </section>

      <Panel
        {...hero}
        className={join(styles.hero, hero!.className)}
        hero
        title={
          over ? 'Yesterday: plans against what happened' : 'The day: plans against what happened'
        }
        source={SAMPLE_DAY_SOURCE}
        data-testid="brief-hero"
      >
        <p className={styles.words} data-testid="brief-words">
          {dayWords(day)}
        </p>
        <DayLoom blocks={day} now={hour} open={actions.block} />
      </Panel>

      <Panel
        {...matters}
        className={join(styles.matters, matters!.className)}
        title={phase === 'morning' ? 'What matters today' : 'What matters before the day ends'}
        source={source}
        data-testid="brief-matters"
      >
        {lines.length ? (
          <ol className={styles.lines}>
            {lines.map((line) => (
              <li key={line.id}>
                <ActionButton
                  className={styles.line}
                  action={actions.line}
                  arg={line.id}
                  aria-label={`${line.word}: ${line.text}. ${line.note}. Opens ${placeName(line.place)}`}
                  data-testid={`brief-line-${line.id}`}
                >
                  <StateChip tone={line.tone}>{line.word}</StateChip>
                  <b>{line.text}</b>
                  <span>{line.note}</span>
                  <em>
                    {/* Paper stocks and rings have their row in Life, so this is not always the module. */}
                    {placeName(line.place)}
                    {line.state === source.state || line.state === 'unknown'
                      ? ''
                      : ` ${line.state.toUpperCase()} ${waited(line.asOf, now.getTime()) ?? ''}`}
                  </em>
                </ActionButton>
              </li>
            ))}
          </ol>
        ) : (
          <p>No rule found anything that matters now.</p>
        )}
        {left.length ? (
          <p className={styles.left} title={left.map((line) => line.text).join('\n')}>
            {plural(left.length, 'smaller thing')} left out:{' '}
            {left.map((line) => line.module).join(', ')}.
          </p>
        ) : null}
      </Panel>

      <Panel
        {...changed}
        className={join(styles.changed, changed!.className)}
        title={age ? `Changed since your last visit, ${age} ago` : 'Changed since your last visit'}
        source={changeSource}
        data-testid="brief-changes"
      >
        {changes ? (
          <ul className={styles.lines}>
            {shown.map((change) => (
              <li key={change.id}>
                <ActionButton
                  className={join(styles.change, moves.snap)}
                  action={actions.change}
                  arg={change.id}
                  data-testid={`brief-change-${change.id}`}
                >
                  <b>{change.title}</b>
                  <span className={styles.turn}>
                    {change.from ? <s>{change.from}</s> : 'new'}
                    <i aria-hidden="true">→</i>
                    <span className={styles.to} data-waits={change.to === NEEDS_YOU || undefined}>
                      {change.to}
                    </span>
                  </span>
                </ActionButton>
              </li>
            ))}
          </ul>
        ) : null}
        {visit ? null : (
          <ul className={styles.kept} aria-label="What the next visit is compared with">
            {KEPT.map(({ name, text }) => {
              const { state, asOf } = sources.find((item) => item.name === name)!.source;
              return (
                <li key={name}>
                  <b>{name}</b>
                  <span>{text}</span>
                  {state === 'unknown' ? <span>not read</span> : <Truth source={{ state, asOf }} />}
                </li>
              );
            })}
          </ul>
        )}
        {changes && !changes.list.length && !changes.gone ? (
          <p>{partial ? 'Nothing moved in what was read.' : 'Nothing moved.'}</p>
        ) : null}
        {more > 0 || changes?.gone ? (
          <p className={styles.left}>
            {[
              more > 0 ? `${more} more changed` : '',
              changes?.gone ? `${changes.gone} are not listed any more` : '',
            ]
              .filter(Boolean)
              .join(', ')}
            .
          </p>
        ) : null}
      </Panel>

      <Panel
        {...history}
        className={join(styles.history, history!.className)}
        title="How much of the plan was done, 14 days"
        source={{ state: 'sample', asOf: null }}
      >
        <Heatgrid
          kind="matrix"
          label="Planned hours that were done, by day"
          rows={WHO}
          columns={DAYS_BACK}
          values={WEEKS}
          unit="%"
          max={100}
        />
      </Panel>

      <Panel
        {...read}
        className={join(styles.read, read!.className)}
        title="What was read"
        source={source}
      >
        <ul className={styles.sources}>
          {sources.map((item) => (
            <li key={item.name} className={styles.source}>
              <b>{item.name}</b>
              <Truth source={item.source} />
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}
