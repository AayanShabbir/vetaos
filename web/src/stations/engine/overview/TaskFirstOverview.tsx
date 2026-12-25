import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { pressAction, registerActions, type NamedAction } from '../../../actions/namedActions';
import { Btn, KeyValue, Meta, SlideIn, StateChip } from '../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { harnessRecords } from '../../../data/engineProvenance';
import { planFixture } from '../../../data/enginePlan';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { ENGINE_TAB_LABELS } from '../../../data/shell';
import { useLedger } from '../../../ledger/ledgerStore';
import { useStation } from '../../../shell/useStation';
import { pullPick } from '../github/pullStatus';
import { useGitHub } from '../github/useGitHub';
import { useWide } from '../shared/useWide';
import { askDataOf } from './askData';
import { overviewNeeds, type Need } from './overviewNeeds';
import { isAlive } from './overviewRuns';
import { SAMPLE_NOW } from './overviewStory';
import { AskVeta } from './parts/AskVeta';
import { EngineHero } from './parts/EngineHero';
import { LimitsPanel } from './parts/LimitsPanel';
import { needsYou } from '../../inbox/asks';
import { useInbox } from '../../inbox/useInbox';
import { NeedsYou } from './parts/NeedsYou';
import { PlanFlow } from './parts/PlanFlow';
import { RunningNow } from './parts/RunningNow';
import { RunWaterfall } from './parts/RunWaterfall';
import { SinceYouLeft } from './parts/SinceYouLeft';
import { toolName } from './toolNames';
import { useOverviewRuns } from './useOverviewRuns';
import styles from './TaskFirst.module.css';

/** What needs the owner, and is it healthy. One tool can filter every panel at once. */
export function TaskFirstOverview() {
  const { selectEngineTab } = useStation();
  const { jumpToPipelineWorkspace, liveHarnessNames } = useEngine();
  const { overrides, selectHarness, requestFleetControl } = useEngineMap();
  const { ledgerReadStatus, refreshLedger } = useLedger();
  const wide = useWide();
  const github = useGitHub();
  const { inbox } = useInbox();
  const read = useOverviewRuns();
  const plan = planFixture.getPlan();
  const [tool, setTool] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const tools = useMemo(
    () => harnessRecords(liveHarnessNames).map((item) => resolveHarness(item.id, overrides)),
    [liveHarnessNames, overrides],
  );
  const name = tool ? toolName(tool) : null;

  // A ledger run does not name its tool, so a filter cannot reach it: its rows stay, and the screen says why.
  const { runs: every, sample } = read;
  const runs = useMemo(
    () => (every && tool && sample ? every.filter((run) => run.tool === tool) : every),
    [every, sample, tool],
  );
  const note = tool && !sample && every ? 'Not filtered: the ledger does not name the tool of a run' : null;
  // Said as the reason of the source, so each panel that shows runs says it.
  const reason = [note, read.source.reason].filter(Boolean).join(' · ') || undefined;
  const shown = note ? { ...read, source: { ...read.source, reason } } : read;

  const allNeeds = overviewNeeds(plan, github);
  const needs = tool ? allNeeds.filter((need) => need.tool === tool) : allNeeds;
  const selected = needs.find((need) => need.id === selectedId) ?? needs[0] ?? null;
  const inspected = needs.find((need) => need.id === inspectedId) ?? null;
  const askData = askDataOf(needs, github, shown, name);

  const openNeed = (id: string) => {
    setSelectedId(id);
    setInspectedId(id);
    rowRefs.current[id]?.focus();
  };
  const closeNeed = () => {
    setInspectedId(null);
    if (selected) rowRefs.current[selected.id]?.focus();
  };
  const go = (need: Need) => {
    if (need.pull) pullPick.key = need.pull;
    // Approval lists one pipeline at a time, so the right one is chosen first.
    else if (need.task) {
      const task = DEMO_SNAPSHOT.tasks.find((item) => item.task_id === need.task)!;
      jumpToPipelineWorkspace(task.workspace_id, task.task_id);
    }
    selectEngineTab(need.target);
  };
  const openRun = (taskId: string) => {
    const task = DEMO_SNAPSHOT.tasks.find((item) => item.task_id === taskId);
    if (!task) return;
    jumpToPipelineWorkspace(task.workspace_id, taskId);
    selectEngineTab('pipelines');
  };

  // The actions keep their identity; what they do follows the last render.
  const latest = useRef({ allNeeds, tools, openNeed, openRun, refreshLedger });
  useEffect(() => {
    latest.current = { allNeeds, tools, openNeed, openRun, refreshLedger };
  });
  const named = useMemo(() => {
    const filter: NamedAction = {
      name: 'overview.filterTool',
      label: (id) => `Show only ${toolName(id)}, or everything again`,
      blocked: (id) => (latest.current.tools.some((item) => item.id === id) ? null : 'There is no such tool'),
      run: (id) => {
        setInspectedId(null);
        setTool((now) => (now === id ? null : id));
      },
    };
    const clear: NamedAction = { name: 'overview.clearFilter', label: () => 'Show every tool', run: () => setTool(null) };
    const need: NamedAction = {
      name: 'overview.openNeed',
      label: (number) => `Open alert ${number}`,
      blocked: (number) => (latest.current.allNeeds.some((item) => item.number === number) ? null : 'There is no such alert'),
      run: (number) => {
        const found = latest.current.allNeeds.find((item) => item.number === number)!;
        setTool((now) => (now && found.tool !== now ? null : now));
        latest.current.openNeed(found.id);
      },
    };
    const run: NamedAction = {
      name: 'overview.openRun',
      label: (taskId) => `Open ${DEMO_SNAPSHOT.tasks.find((task) => task.task_id === taskId)?.title ?? 'this run'} in Pipelines`,
      blocked: (taskId) => (DEMO_SNAPSHOT.tasks.some((task) => task.task_id === taskId) ? null : 'There is no such task'),
      run: (taskId) => latest.current.openRun(taskId),
    };
    const ledger: NamedAction = {
      name: 'overview.readLedger',
      label: () => 'Read the engine ledger again',
      run: () => void latest.current.refreshLedger(),
    };
    return { filter, clear, need, run, ledger };
  }, []);
  useEffect(() => registerActions(Object.values(named)), [named]);

  const filterBy = (id: string) => pressAction(named.filter.name, id);

  useEffect(() => {
    if (!inspectedId && !tool) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      // The detail is on top, so it closes first; the next Escape lets the filter go.
      if (inspectedId) {
        setInspectedId(null);
        rowRefs.current[inspectedId]?.focus();
      } else setTool(null);
    };
    // Capture so Escape works here before the shell leaves Engine.
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [inspectedId, tool]);

  const onNeedKey = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const index = needs.findIndex((need) => need.id === id);
    const to = {
      ArrowDown: (index + 1) % needs.length,
      ArrowUp: (index - 1 + needs.length) % needs.length,
      Home: 0,
      End: needs.length - 1,
    }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      const next = needs[to]!;
      setSelectedId(next.id);
      rowRefs.current[next.id]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openNeed(id);
    }
  };

  // With nothing to list under Running, its room goes to what needs the owner.
  const quiet = read.sample ? !runs?.some((run) => isAlive(run) || run.state === 'queued') : !runs?.length;

  const needsPanel = (
    <NeedsYou
      needs={needs}
      waiting={needsYou(inbox)}
      hidden={allNeeds.length - needs.length}
      toolName={name}
      now={SAMPLE_NOW}
      liveNow={read.clock}
      unread={github.source === 'denied' || github.source === 'unavailable' ? github.reason : null}
      roomy={quiet}
      selectedId={selected?.id ?? ''}
      openedId={inspected?.id ?? null}
      rowRef={(id) => (element) => {
        rowRefs.current[id] = element;
      }}
      onOpen={openNeed}
      onKey={onNeedKey}
      onGo={go}
    />
  );
  const running = (
    <RunningNow read={shown} runs={runs} ledgerState={ledgerReadStatus} readAgain={named.ledger} onOpen={openRun} />
  );

  return (
    <>
      <div className={styles.overview} data-testid="g02-task-first" data-tool={tool ?? undefined}>
        <div className={styles.left}>
          <SinceYouLeft read={shown} runs={runs} />
          <LimitsPanel
            tools={tools}
            tool={tool}
            onTool={filterBy}
            onFleet={(id) => {
              selectHarness(id);
              requestFleetControl();
              selectEngineTab('fleet');
            }}
          />
        </div>

        <div className={styles.hero}>
          <EngineHero
            read={shown}
            runs={runs}
            tools={tools}
            tool={tool}
            onTool={filterBy}
            actions={
              <>
                {name ? (
                  <Btn action={named.clear} className={styles.only}>
                    Only {name} · show all <kbd aria-hidden="true">Esc</kbd>
                  </Btn>
                ) : null}
                <Btn data-testid="g02-active-work" onClick={() => selectEngineTab('pipelines')}>
                  Active work
                </Btn>
                <Btn data-testid="g02-review-plan" onClick={() => selectEngineTab('plan')}>
                  Review plan
                </Btn>
              </>
            }
          />
        </div>

        {wide ? (
          <>
            <div className={styles.right}>
              {needsPanel}
              <AskVeta data={askData} className={styles.rest} />
            </div>
            <div className={styles.far}>
              {running}
              <PlanFlow plan={plan} className={styles.plan} />
            </div>
          </>
        ) : (
          <div className={styles.right} data-quiet={quiet || undefined}>
            {needsPanel}
            {running}
          </div>
        )}

        <div className={styles.fall}>
          <RunWaterfall read={shown} runs={runs} tool={tool} onTool={filterBy} />
        </div>
      </div>

      {inspected ? (
        <SlideIn
          open
          onClose={closeNeed}
          id="g02-alert-detail"
          aria-label="Alert detail"
          data-testid="g02-alert-detail"
          title={inspected.title}
          meta={inspected.verb}
        >
          <StateChip tone={inspected.tone}>{inspected.state}</StateChip>
          <KeyValue
            rows={[
              ['Why', inspected.reason],
              [
                'Holds up',
                inspected.holds === null ? 'Not known' : inspected.holds.length ? inspected.holds.join(', ') : 'No other work',
              ],
              ['Next', `Opens ${ENGINE_TAB_LABELS[inspected.target]} for this alert.`],
              ['Action', `${inspected.actionLabel} · ${inspected.scope}`],
            ]}
          />
          <div className={styles.detailActions}>
            <Btn
              variant="chosen"
              data-testid="g02-inspector-action"
              onClick={() => go(inspected)}
            >
              {inspected.actionLabel}
            </Btn>
            <Btn variant="quiet" data-testid="g02-alert-close" onClick={closeNeed}>
              Back to the list
            </Btn>
          </div>
          <Meta>Read only · nothing submits</Meta>
        </SlideIn>
      ) : null}
    </>
  );
}
