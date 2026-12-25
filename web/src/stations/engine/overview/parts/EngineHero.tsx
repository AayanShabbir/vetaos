import { useMemo, type ReactNode } from 'react';
import { Meta, Panel } from '../../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../../data/engineMapStore';
import { harnessRecords } from '../../../../data/engineProvenance';
import { useEngine } from '../../../../data/engineStore';
import type { HoloStatus } from '../../../../data/harnesses';
import type { LedgerRunState } from '../../../../ledger/ledgerContract';
import { useLedger } from '../../../../ledger/ledgerStore';
import styles from '../EngineHero.module.css';

type Source = 'LIVE' | 'STALE' | 'SAMPLE' | 'UNKNOWN';
const SOURCE_MARK: Record<Source, string> = { LIVE: '●', STALE: '◐', SAMPLE: '◇', UNKNOWN: '?' };

interface Figure {
  id: string;
  mark: string;
  label: string;
  tone: 'running' | 'wait' | 'done' | 'fail' | 'idle';
  /** Null is a count nobody has read. It is drawn as a dash, never as 0. */
  value: number | null;
}

const RUN_FIGURES: ReadonlyArray<Omit<Figure, 'value'> & { state: LedgerRunState }> = [
  { id: 'runs-running', mark: '▶', label: 'Running', tone: 'running', state: 'running' },
  { id: 'runs-queued', mark: '○', label: 'Queued', tone: 'idle', state: 'queued' },
  { id: 'runs-done', mark: '●', label: 'Done', tone: 'done', state: 'succeeded' },
  { id: 'runs-failed', mark: '▲', label: 'Failed', tone: 'fail', state: 'failed' },
];

/** Marks, words and states are those of the Fleet health panel beside it. */
const TOOL_FIGURES: ReadonlyArray<Omit<Figure, 'value'> & { status: HoloStatus }> = [
  { id: 'tools-working', mark: '▶', label: 'Working', tone: 'running', status: 'working' },
  { id: 'tools-attention', mark: '◆', label: 'Attention', tone: 'wait', status: 'attention' },
  { id: 'tools-idle', mark: '○', label: 'Idle', tone: 'idle', status: 'idle' },
  { id: 'tools-offline', mark: '×', label: 'Offline', tone: 'idle', status: 'offline' },
];

function Group({
  title,
  source,
  note,
  figures,
}: {
  title: string;
  source: Source;
  note: string;
  figures: readonly Figure[];
}) {
  return (
    <div className={styles.group} data-source={source}>
      <div className={styles.head}>
        <h3>{title}</h3>
        <span className={styles.source}>
          <span aria-hidden="true">{SOURCE_MARK[source]}</span> {source}
        </span>
        <Meta>{note}</Meta>
      </div>
      <dl className={styles.figures}>
        {figures.map(({ id, mark, label, tone, value }) => (
          <div key={id} data-testid={`hero-${id}`} data-tone={value ? tone : undefined}>
            <dt>
              <span aria-hidden="true">{mark}</span> {label}
            </dt>
            <dd>
              {value ?? (
                <>
                  <span aria-hidden="true">—</span>
                  <span className="sr-only">Unknown</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function useRuns(): { source: Source; note: string; figures: Figure[] } {
  const { ledgerReadStatus, ledgerResult } = useLedger();
  const read = ledgerResult?.state === 'live' || ledgerResult?.state === 'cached' ? ledgerResult : null;
  const count = (state: LedgerRunState) => (read ? read.runs.filter((run) => run.state === state).length : null);
  const figures = RUN_FIGURES.map(({ state, ...figure }) => ({ ...figure, value: count(state) }));
  if (read) {
    const other = read.runs.length - figures.reduce((sum, figure) => sum + (figure.value ?? 0), 0);
    return {
      source: read.state === 'live' ? 'LIVE' : 'STALE',
      note: `${read.runs.length} ${read.runs.length === 1 ? 'run' : 'runs'} read at ${read.fetched_at.slice(11, 16)} UTC${other ? ` · ${other} in another state` : ''}`,
      figures,
    };
  }
  const note =
    ledgerReadStatus === 'loading'
      ? 'Checking the engine ledger'
      : ledgerReadStatus === 'denied'
        ? 'The engine ledger denied access'
        : 'The engine ledger was not read';
  return { source: 'UNKNOWN', note, figures };
}

function useTools() {
  const { liveHarnessNames } = useEngine();
  const { overrides } = useEngineMap();
  return useMemo(
    () => harnessRecords(liveHarnessNames).map((tool) => resolveHarness(tool.id, overrides)),
    [liveHarnessNames, overrides],
  );
}

/** The Overview's hero slot. For now it holds the run and tool counts as large numbers. */
export function EngineHero({ actions }: { actions: ReactNode }) {
  const runs = useRuns();
  const tools = useTools();
  return (
    <Panel
      className={styles.hero}
      bodyClassName={styles.body}
      data-testid="engine-hero"
      aria-label="Runs and tools"
      title="Runs and tools"
      actions={actions}
    >
      <Group title="Runs" {...runs} />
      <Group
        title="Tools"
        source="SAMPLE"
        note={`${tools.length} tools`}
        figures={TOOL_FIGURES.map(({ status, ...figure }) => ({
          ...figure,
          value: tools.filter((tool) => tool.holoStatus === status).length,
        }))}
      />
    </Panel>
  );
}
