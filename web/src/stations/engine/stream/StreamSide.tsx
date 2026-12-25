import { useMemo } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { Panel, whole, type Source } from '../../../components/deck';
import { Btn, Empty, Meta } from '../../../components/kit/kit';
import type { StreamActions } from './EngineStreamView';
import { clockText, FAILED, KIND_MARK, KINDS, PAST_MARK, tookText } from './lines';
import { Marked } from './StreamLog';
import type { StreamState } from './streamStore';
import styles from './Stream.module.css';

const MOST = 200;

/** What went wrong. What is still open comes first, then the rest, oldest on top: later ones often follow from it. */
export function StreamFailures({ state, source, actions }: { state: StreamState; source: Source; actions: StreamActions }) {
  const { lines, names, chosen, question, loading, open } = state;
  const failures = useMemo(
    () => [...state.failures.filter((place) => open.has(place)), ...state.failures.filter((place) => !open.has(place))],
    [state.failures, open],
  );
  const still = failures.filter((place) => open.has(place)).length;
  return (
    <Panel title={failures.length ? `Failures, ${whole(still)} of ${whole(failures.length)} open` : 'Failures'} source={source} className={styles.failures} data-testid="stream-failures">
      {failures.length ? (
        <ol className={styles.failList}>
          {failures.slice(0, MOST).map((place) => {
            const line = lines[place]!;
            return (
              <li key={place}>
                <ActionButton className={styles.fail} data-open={open.has(place) || undefined} aria-current={chosen?.to === place || undefined} action={actions.goTo} arg={String(place)}>
                  <span className={styles.failMark} aria-hidden="true">
                    {open.has(place) ? KIND_MARK.failed : PAST_MARK}
                  </span>
                  <span className={styles.failText}>
                    <Marked text={line.text} wanted={question.text} />
                  </span>
                  <Meta className={styles.failAbout}>
                    {clockText(line.at).slice(0, 8)} · {names.runs[line.run]?.name} · {names.tools[line.tool]} · {open.has(place) ? 'open' : 'got past'}
                  </Meta>
                </ActionButton>
              </li>
            );
          })}
          {failures.length > MOST ? (
            <li>
              <Meta>{whole(failures.length - MOST)} more. Filter to see them.</Meta>
            </li>
          ) : null}
        </ol>
      ) : (
        <Empty title={loading ? 'Reading the lines' : 'No line here failed'} loading={loading} />
      )}
    </Panel>
  );
}

/**
 * One line in full, with what the same run did just before and after it. An ultrawide window always has
 * room for it, so there it shows the newest open failure until the owner chooses, or else the newest one.
 */
export function StreamLinePanel({
  state,
  source,
  actions,
  wide,
}: {
  state: StreamState;
  source: Source;
  actions: StreamActions;
  wide: boolean;
}) {
  const { chosen, lines, names, until, failures, open, loading } = state;
  const newest = failures.filter((place) => open.has(place)).at(-1) ?? failures.at(-1) ?? null;
  const at = chosen?.to ?? newest;
  const line = at === null ? undefined : lines[at];
  const reach = wide ? 12 : 3;
  const around = useMemo(() => {
    if (at === null || !lines[at]) return [];
    const { run } = lines[at];
    const before: number[] = [];
    for (let index = at - 1; index >= 0 && before.length < reach; index -= 1) if (lines[index]!.run === run) before.unshift(index);
    const after: number[] = [];
    for (let index = at + 1; index < until && after.length < reach; index += 1) if (lines[index]!.run === run) after.push(index);
    return [...before, at, ...after];
  }, [at, lines, reach, until]);

  if (!line || at === null) {
    return (
      <Panel title="Chosen line" source={source} className={styles.detail} data-testid="stream-line">
        <Empty title={loading ? 'Reading the lines' : 'No line is chosen'} loading={loading}>
          {loading ? null : <p>Press a line, a mark in the waterfall, or f for the first failure.</p>}
        </Empty>
      </Panel>
    );
  }
  const run = names.runs[line.run];
  const kind = KINDS[line.kind]!;
  const past = line.kind === FAILED && !open.has(at);
  const word = chosen ? 'Line' : past ? 'Newest failure, line' : 'Open failure, line';
  const markOf = (index: number) => (lines[index]!.kind === FAILED && !open.has(index) ? PAST_MARK : KIND_MARK[KINDS[lines[index]!.kind]!]);
  return (
    <Panel title={`${word} ${whole(at + 1)}`} source={source} className={styles.detail} data-testid="stream-line">
      <p className={styles.full} data-kind={kind} data-past={past || undefined}>
        <span aria-hidden="true">{markOf(at)}</span> <span className={styles.fullKind}>{kind}</span> {line.text}
      </p>
      <div className={styles.about}>
        <Meta>
          {[run?.name, run?.by, names.tools[line.tool], clockText(line.at), line.took === null ? null : `took ${tookText(line.took)}`, past ? 'the run got past it' : null]
            .filter(Boolean)
            .join(' · ')}
        </Meta>
        <span className={styles.aboutActions}>
          <Btn action={actions.onlyRun} arg={run?.name}>
            Only this run
          </Btn>
          <Btn action={actions.nextFailure}>
            Next failure <kbd aria-hidden="true">F</kbd>
          </Btn>
        </span>
      </div>
      <ol className={styles.around} aria-label={`${run?.name}, around this line`}>
        {around.map((index, place) => (
          <li key={index} data-near={Math.abs(place - around.indexOf(at)) <= 1 || undefined} data-kind={KINDS[lines[index]!.kind]} data-here={index === at || undefined} data-past={(lines[index]!.kind === FAILED && !open.has(index)) || undefined}>
            <span>{clockText(lines[index]!.at)}</span>
            <span className={styles.aroundMark} aria-hidden="true">
              {markOf(index)}
            </span>
            <span className={styles.aroundText} title={lines[index]!.text}>{lines[index]!.text}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
