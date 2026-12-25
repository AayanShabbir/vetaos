import { useMemo } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { Panel, whole, type Source } from '../../../components/deck';
import { Btn, Empty, Meta } from '../../../components/kit/kit';
import type { StreamActions } from './EngineStreamView';
import { clockText, FAILED, KIND_MARK, KINDS, tookText } from './lines';
import { Marked } from './StreamLog';
import type { StreamState } from './streamStore';
import styles from './Stream.module.css';

const MOST = 200;

/** What went wrong, the first one on top, because later ones often follow from it. */
export function StreamFailures({ state, source, actions }: { state: StreamState; source: Source; actions: StreamActions }) {
  const { hits, lines, names, chosen, question } = state;
  const failures = useMemo(() => Array.from(hits).filter((place) => lines[place]!.kind === FAILED), [hits, lines]);
  return (
    <Panel title={failures.length ? `Failures, ${whole(failures.length)}` : 'Failures'} source={source} className={styles.failures} data-testid="stream-failures">
      {failures.length ? (
        <ol className={styles.failList}>
          {failures.slice(0, MOST).map((place) => {
            const line = lines[place]!;
            return (
              <li key={place}>
                <ActionButton className={styles.fail} aria-current={chosen?.to === place || undefined} action={actions.goTo} arg={String(place)}>
                  <span className={styles.failMark} aria-hidden="true">
                    ▲
                  </span>
                  <span className={styles.failText}>
                    <Marked text={line.text} wanted={question.text} />
                  </span>
                  <Meta className={styles.failAbout}>
                    {clockText(line.at).slice(0, 8)} · {names.runs[line.run]?.name} · {names.tools[line.tool]}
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
        <Empty title={source.state === 'unknown' ? 'Not known' : 'No line here failed'} />
      )}
    </Panel>
  );
}

/**
 * One line in full, with what the same run did just before and after it. An ultrawide window always has
 * room for it, so there it shows the newest failure until the owner chooses.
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
  const { chosen, hits, lines, names, until } = state;
  const newest = useMemo(() => {
    for (let place = hits.length - 1; place >= 0; place -= 1) if (lines[hits[place]!]!.kind === FAILED) return hits[place]!;
    return null;
  }, [hits, lines]);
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
        <Empty title="No line is chosen">
          <p>Press a line, a mark in the waterfall, or f for the first failure.</p>
        </Empty>
      </Panel>
    );
  }
  const run = names.runs[line.run];
  const kind = KINDS[line.kind]!;
  return (
    <Panel title={`${chosen ? 'Line' : 'Newest failure, line'} ${whole(at + 1)}`} source={source} className={styles.detail} data-testid="stream-line">
      <p className={styles.full} data-kind={kind}>
        <span aria-hidden="true">{KIND_MARK[kind]}</span> <span className={styles.fullKind}>{kind}</span> {line.text}
      </p>
      <div className={styles.about}>
        <Meta>
          {[run?.name, run?.by, names.tools[line.tool], clockText(line.at), line.took === null ? null : `took ${tookText(line.took)}`]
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
        {around.map((index) => (
          <li key={index} data-kind={KINDS[lines[index]!.kind]} data-here={index === at || undefined}>
            <span>{clockText(lines[index]!.at)}</span>
            <span aria-hidden="true">{KIND_MARK[KINDS[lines[index]!.kind]!]}</span>
            <span className={styles.aroundText}>{lines[index]!.text}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
