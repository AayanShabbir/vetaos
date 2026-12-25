import { useMemo, type ReactNode } from 'react';
import { Panel, Tick, Truth } from '../../../../components/deck';
import { Meta, Row, StateChip } from '../../../../components/kit/kit';
import type { HarnessProvenance } from '../../../../data/engineProvenance';
import type { HoloStatus } from '../../../../data/harnesses';
import type { LedgerRunState } from '../../../../ledger/ledgerContract';
import { clockText, HOUR, isAlive, runSignal, worstRun, type DeckRun } from '../overviewRuns';
import { SAMPLE } from '../overviewStory';
import type { OverviewRuns } from '../useOverviewRuns';
import { toolName } from '../toolNames';
import styles from '../EngineHero.module.css';

/** What the hero slot gets. The Reactor takes the same: runs, tools, and the filter it sets when an arc is pressed. */
export interface HeroProps {
  read: OverviewRuns;
  /** Already filtered. Null when nobody has read them. */
  runs: readonly DeckRun[] | null;
  tools: readonly HarnessProvenance[];
  tool: string | null;
  onTool: (id: string) => void;
}

const RUN_FIGURES: ReadonlyArray<{ id: string; mark: string; label: string; tone: string; state: LedgerRunState }> = [
  { id: 'runs-queued', mark: '○', label: 'Queued', tone: 'idle', state: 'queued' },
  { id: 'runs-done', mark: '●', label: 'Done', tone: 'done', state: 'succeeded' },
  { id: 'runs-failed', mark: '▲', label: 'Failed', tone: 'fail', state: 'failed' },
];

const TOOL_STATES: Record<HoloStatus, { mark: string; label: string; tone: string }> = {
  working: { mark: '▶', label: 'Working', tone: 'running' },
  attention: { mark: '◆', label: 'Attention', tone: 'wait' },
  idle: { mark: '○', label: 'Idle', tone: 'idle' },
  offline: { mark: '×', label: 'Offline', tone: 'idle' },
};

function Runs({ read, runs }: Pick<HeroProps, 'read' | 'runs'>) {
  const count = (state: LedgerRunState) => (runs ? runs.filter((run) => run.state === state).length : null);
  const alive = runs ? runs.filter((run) => run.state === 'running').length : null;
  const shown = (alive ?? 0) + RUN_FIGURES.reduce((sum, figure) => sum + (count(figure.state) ?? 0), 0);
  const other = runs ? runs.length - shown : 0;
  // Only what is alive, waits, or broke in the last hour counts as the state of now.
  const worst = runs
    ? worstRun(runs.filter((run) => isAlive(run) || (run.end ?? run.start) >= read.now - HOUR))
    : null;
  const signal = worst ? runSignal(worst) : null;
  return (
    <div className={styles.runs}>
      <dl className={styles.figures}>
        <div className={styles.core} data-testid="hero-runs-running" data-tone={alive ? 'running' : undefined}>
          <dt>
            <span aria-hidden="true">▶</span> Running
          </dt>
          <dd>
            <Tick value={alive} />
          </dd>
        </div>
        {RUN_FIGURES.map(({ id, mark, label, tone, state }) => {
          const value = count(state);
          return (
            <div key={id} data-testid={`hero-${id}`} data-tone={value ? tone : undefined}>
              <dt>
                <span aria-hidden="true">{mark}</span> {label}
              </dt>
              <dd>
                <Tick value={value} />
              </dd>
            </div>
          );
        })}
      </dl>
      <p className={styles.worst}>
        {worst && signal ? (
          <>
            <Meta>Worst state, last hour</Meta>
            <StateChip tone={signal.tone === 'run' ? 'ok' : signal.tone}>{signal.word}</StateChip>
            <span>{worst.title}</span>
            {worst.tool ? <Meta>{toolName(worst.tool)}</Meta> : null}
          </>
        ) : (
          <Meta>{runs ? 'No run in the last hour' : 'State of the runs not known'}</Meta>
        )}
      </p>
      {runs ? (
        <Meta>{`${runs.length} ${runs.length === 1 ? 'run' : 'runs'} read at ${clockText(
          read.source.asOf ? Date.parse(read.source.asOf) : read.now,
          'UTC',
        )} UTC${other ? ` · ${other} in another state` : ''}`}</Meta>
      ) : null}
    </div>
  );
}

function Tools({ read, runs, tools, tool, onTool }: HeroProps) {
  const alive = useMemo(() => {
    const counts = new Map<string, number>();
    for (const run of runs ?? []) if (run.tool && isAlive(run)) counts.set(run.tool, (counts.get(run.tool) ?? 0) + 1);
    return counts;
  }, [runs]);
  return (
    <div className={styles.tools}>
      <div className={styles.toolHead}>
        <h3>{`${tools.length} tools`}</h3>
        <dl>
          {(Object.keys(TOOL_STATES) as HoloStatus[]).map((status) => {
            const { mark, label, tone } = TOOL_STATES[status];
            const value = tools.filter((item) => item.holoStatus === status).length;
            return (
              <div key={status} data-testid={`hero-tools-${status}`} data-tone={value ? tone : undefined}>
                <dt>
                  <span aria-hidden="true">{mark}</span> {label}
                </dt>
                <dd>{value}</dd>
              </div>
            );
          })}
        </dl>
        <Truth source={SAMPLE} />
      </div>
      <ul className={styles.toolList}>
        {tools.map((item) => {
          const state = TOOL_STATES[item.holoStatus];
          const count = alive.get(item.id) ?? 0;
          return (
            <li key={item.id} data-tone={state.tone}>
              <Row
                className={styles.tool}
                data-testid={`hero-tool-${item.id}`}
                data-action="overview.filterTool"
                aria-pressed={item.id === tool}
                selected={item.id === tool}
                onClick={() => onTool(item.id)}
                title={item.name}
                trailing={read.sample && count ? <Meta>{`${count} ${count === 1 ? 'run' : 'runs'}`}</Meta> : null}
                meta={
                  <>
                    <span className={styles.mark} aria-hidden="true">
                      {state.mark}
                    </span>{' '}
                    {state.label}
                  </>
                }
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The Overview's hero slot. It holds the run and tool counts until the Reactor takes its body over. */
export function EngineHero({ actions, ...props }: HeroProps & { actions: ReactNode }) {
  return (
    <Panel hero title="Runs and tools" source={props.read.source} actions={actions} className={styles.hero} data-testid="engine-hero">
      <Runs read={props.read} runs={props.runs} />
      <Tools {...props} />
    </Panel>
  );
}
