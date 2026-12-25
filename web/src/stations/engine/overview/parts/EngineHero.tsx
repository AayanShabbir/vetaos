import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Panel, Tick, Truth } from '../../../../components/deck';
import { Btn, Meta } from '../../../../components/kit/kit';
import { useOnlyStage } from '../../../../components/stage/useOnlyStage';
import type { HarnessProvenance } from '../../../../data/engineProvenance';
import type { LedgerRunState } from '../../../../ledger/ledgerContract';
import { useLedger } from '../../../../ledger/ledgerStore';
import { useMotionLevel } from '../../../../motion';
import { Reactor } from '../../reactor/Reactor';
import { STATE_WORD } from '../../reactor/layout';
import { countsBeside, heroReactorState, sampleToolStates, statusOf, type ToolStatus } from '../heroReactor';
import { clockText, isAlive, type DeckRun } from '../overviewRuns';
import { SAMPLE } from '../overviewStory';
import type { OverviewRuns } from '../useOverviewRuns';
import styles from '../EngineHero.module.css';

export interface HeroProps {
  read: OverviewRuns;
  /** Already filtered. Null when nobody has read them. */
  runs: readonly DeckRun[] | null;
  tools: readonly HarnessProvenance[];
  tool: string | null;
  onTool: (id: string) => void;
}

const RUN_FIGURES: ReadonlyArray<{ id: string; mark: string; label: string; tone: string; state: LedgerRunState }> = [
  { id: 'runs-running', mark: '▶', label: 'Running', tone: 'running', state: 'running' },
  { id: 'runs-queued', mark: '○', label: 'Queued', tone: 'idle', state: 'queued' },
  { id: 'runs-done', mark: '●', label: 'Done', tone: 'done', state: 'succeeded' },
  { id: 'runs-failed', mark: '▲', label: 'Failed', tone: 'fail', state: 'failed' },
];

const TOOL_STATES: Record<ToolStatus, { mark: string; label: string; tone: string }> = {
  working: { mark: '▶', label: 'Running', tone: 'running' },
  attention: { mark: '◆', label: 'Needs you', tone: 'wait' },
  failed: { mark: '▲', label: 'Failed', tone: 'fail' },
  idle: { mark: '○', label: 'Idle', tone: 'idle' },
  offline: { mark: '×', label: 'Signed out', tone: 'idle' },
};

function Runs({ read, runs }: Pick<HeroProps, 'read' | 'runs'>) {
  const count = (state: LedgerRunState) => (runs ? runs.filter((run) => run.state === state).length : null);
  const other = runs ? runs.length - RUN_FIGURES.reduce((sum, { state }) => sum + count(state)!, 0) : 0;
  // They are alive, so they count as running; the ring shows them under "Needs you".
  const waits = runs?.filter((run) => isAlive(run) && run.waitsFrom !== undefined).length ?? 0;
  return (
    <div className={styles.runs}>
      <dl className={styles.figures}>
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
      <Meta>
        {runs
          ? `${runs.length} ${runs.length === 1 ? 'run' : 'runs'} read at ${clockText(
              read.source.asOf ? Date.parse(read.source.asOf) : read.now,
              'UTC',
            )} UTC${other ? ` · ${other} in another state` : ''}${waits ? ` · ${waits} of the running wait for you` : ''}`
          : 'State of the runs not known'}
      </Meta>
    </div>
  );
}

function Tools({ tools, tool, onTool }: Pick<HeroProps, 'tools' | 'tool' | 'onTool'>) {
  const states = useMemo(() => sampleToolStates(), []);
  const stateOf = (id: string) => states.get(id) ?? 'unknown';
  return (
    <div className={styles.tools}>
      <div className={styles.toolHead}>
        <h3>{`${tools.length} tools`}</h3>
        <dl>
          {(Object.keys(TOOL_STATES) as ToolStatus[]).map((status) => {
            const { mark, label, tone } = TOOL_STATES[status];
            const value = tools.filter((item) => statusOf(stateOf(item.id)) === status).length;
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
          const state = stateOf(item.id);
          const { mark, tone } = TOOL_STATES[statusOf(state)];
          return (
            <li key={item.id} data-tone={tone}>
              <Btn
                className={styles.tool}
                data-testid={`hero-tool-${item.id}`}
                data-action="overview.filterTool"
                aria-pressed={item.id === tool}
                title={`${item.name}: ${STATE_WORD[state].toLowerCase()}`}
                onClick={() => onTool(item.id)}
              >
                <span className={styles.mark} aria-hidden="true">
                  {mark}
                </span>
                {item.name}
                <span className="sr-only">, {STATE_WORD[state]}</span>
              </Btn>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The Overview's hero: the Reactor, with the counts of the runs and the tools that filter the screen under it. */
export function EngineHero({ actions, ...props }: HeroProps & { actions: ReactNode }) {
  const { read, runs, tools, tool, onTool } = props;
  const { ledgerResult } = useLedger();
  const place = useRef<HTMLDivElement>(null);
  const on = useOnlyStage(place);
  const [beside, setBeside] = useState(false);
  useLayoutEffect(() => {
    const box = place.current;
    if (!box) return;
    const fit = () => setBeside(countsBeside(box.clientWidth, box.clientHeight));
    fit();
    if (typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(fit);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, []);
  const reduced = useMotionLevel() !== 'full';
  const { sample, source, runs: every } = read;
  const state = useMemo(
    () => heroReactorState(sample, every, source.reason, ledgerResult),
    [sample, every, source.reason, ledgerResult],
  );
  return (
    <Panel hero title="Runs and tools" source={read.source} actions={actions} className={styles.hero} data-testid="engine-hero">
      <div ref={place} className={styles.reactor} data-beside={beside || undefined} data-testid="engine-reactor">
        {on ? <Reactor state={state} reduced={reduced} onSelect={onTool} /> : null}
        <Runs read={read} runs={runs} />
      </div>
      <Tools tools={tools} tool={tool} onTool={onTool} />
    </Panel>
  );
}
