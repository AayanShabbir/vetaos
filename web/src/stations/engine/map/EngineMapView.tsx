import { useMemo, useState } from 'react';
import type { SpriteState } from '../../../components/HarnessSprite';
import {
  Btn,
  Count,
  hueProps,
  KeyValue,
  Meta,
  Meter,
  Panel,
  Row,
  RowList,
  SectionTitle,
  StateChip,
  type Tone,
} from '../../../components/kit/kit';
import { useEngineMap } from '../../../data/engineMapStore';
import { useEngine } from '../../../data/engineStore';
import { canonicalHarnessName } from '../../../data/harnesses';
import { DEMO_SNAPSHOT, type SavantTask } from '../../../data/savant';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { MACHINE_FACTS } from '../fleet/fleetOverview';
import { useMacStatus } from '../shared/useMacStatus';
import { useWide } from '../shared/useWide';
import { EngineWorkspacePanel } from '../workspaces/EngineWorkspacePanel';
import {
  agentsOn,
  budgetText,
  buildAgents,
  buildLinks,
  firstAgentForPlace,
  openTaskForPlace,
  PLACES,
  summarizePlace,
  tasksOnPlace,
  taskStateText,
  taskTone,
  type AgentView,
  type LinkView,
  type Place,
} from './mapModel';
import { Mark } from './parts/Mark';
import styles from './EngineMapView.module.css';

type Pick = { kind: 'agent'; id: string } | { kind: 'place'; place: Place };

const SPRITE: Record<Tone, SpriteState> = {
  ok: 'working',
  wait: 'attention',
  fail: 'offline',
  idle: 'idle',
};

function PlaceCard({
  place,
  agents,
  tasks,
  links,
  picked,
  wide,
  onPick,
  onPipelines,
}: {
  place: Place;
  agents: readonly AgentView[];
  tasks: readonly SavantTask[];
  links: readonly LinkView[];
  picked: Pick;
  wide: boolean;
  onPick: (pick: Pick) => void;
  onPipelines: (task: SavantTask) => void;
}) {
  const summary = summarizePlace(agents);
  const pickedPlace = picked.kind === 'place' && picked.place === place;
  const incoming = links.filter((link) => link.to === place).length;
  const outgoing = links.filter((link) => link.from === place).length;
  const placeTasks = tasksOnPlace(tasks, agents, place);
  const machine = MACHINE_FACTS.find((fact) => fact.id === place);
  const mac = useMacStatus(place === 'Mac');
  return (
    <Panel
      className={styles.place}
      data-place={place}
      data-picked={pickedPlace || undefined}
      title={
        <button
          type="button"
          className={styles.placePick}
          aria-pressed={pickedPlace}
          onClick={() => onPick({ kind: 'place', place })}
        >
          <span className={styles.placeName}>{place}</span>
          <Meta>{`${summary.agents} agents · ${summary.working} running · ${summary.needs} need you`}</Meta>
        </button>
      }
    >
      <ul className={styles.agents} aria-label={`${place} agents`} role="listbox">
        {agents.map((agent) => {
          const chosen = picked.kind === 'agent' && picked.id === agent.id;
          const hue = hueProps(agent.id);
          return (
            <li key={agent.id}>
              <button
                type="button"
                {...hue}
                role="option"
                aria-selected={chosen}
                data-harness-id={agent.id}
                data-agent={agent.id}
                data-state={agent.state}
                className={[hue.className, styles.agent, chosen && styles.agentChosen].filter(Boolean).join(' ')}
                onClick={() => onPick({ kind: 'agent', id: agent.id })}
              >
                <span className={styles.agentHead}>
                  <Mark id={agent.id} state={SPRITE[agent.state]} />
                  <strong className={styles.agentName}>{agent.name}</strong>
                  <StateChip tone={agent.state} className={styles.agentChip}>
                    {agent.stateLabel}
                  </StateChip>
                </span>
                <span className={styles.agentTask}>
                  {agent.task ? agent.task.title : 'No task assigned'}
                </span>
                <span className={styles.agentFacts}>
                  <span>
                    <Meta>
                      {agent.task ? `${agent.task.elapsed} of ${agent.task.budget}` : 'No task budget'}
                    </Meta>
                    {agent.taskPct !== null ? (
                      <Meter label={`${agent.name} task progress`} value={agent.taskPct} />
                    ) : null}
                  </span>
                  <span>
                    <Meta>
                      {agent.used === null ? 'Budget not reported' : `Budget ${agent.used} of ${agent.limit}`}
                    </Meta>
                    <Meter label={`${agent.name} budget used`} value={agent.budgetPct ?? 0} />
                  </span>
                </span>
                {wide ? (
                  <Meta>{`Context ${agent.contextPct === null ? '—' : `${agent.contextPct}%`} · Queue ${agent.queue}`}</Meta>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      {wide ? (
        <>
          <SectionTitle>Work on this machine</SectionTitle>
          {placeTasks.length ? (
            <RowList aria-label={`Work on ${place}`}>
              {placeTasks.map((task) => (
                <li key={task.task_id}>
                  <Row
                    onClick={() => onPipelines(task)}
                    title={task.title}
                    trailing={<StateChip tone={taskTone(task)}>{taskStateText(task)}</StateChip>}
                    meta={canonicalHarnessName(task.harness)}
                  />
                </li>
              ))}
            </RowList>
          ) : (
            <Meta>No sample tasks on this machine.</Meta>
          )}
          {machine ? (
            <>
              <SectionTitle>Services</SectionTitle>
              <KeyValue
                rows={[
                  ['Known', mac ?? machine.known],
                  ['Services', machine.services],
                  ...(machine.note ? ([['Note', machine.note]] as const) : []),
                ]}
              />
            </>
          ) : null}
        </>
      ) : null}
      <footer className={styles.placeFoot}>
        <Meta>{`Budget used ${budgetText(summary)}`}</Meta>
        <Meta>
          {incoming || outgoing
            ? `${incoming} waiting here · ${outgoing} feeding another place`
            : 'No cross-place waits'}
        </Meta>
      </footer>
    </Panel>
  );
}

function LinkLane({ links }: { links: readonly LinkView[] }) {
  const caption = links.length
    ? links.map((link) => link.label).join(' · ')
    : 'No task waits on a task running on another place.';
  return (
    <div className={styles.lane}>
      <svg
        className={styles.links}
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {links.map((link) => {
          const x1 = 50 + PLACES.indexOf(link.from) * 100;
          const x2 = 50 + PLACES.indexOf(link.to) * 100;
          const d = `M${x1} 100 C${x1} 30 ${x2} 30 ${x2} 100`;
          return (
            <g key={link.id} data-link={`${link.from}-${link.to}`}>
              <path className={styles.linkTrack} d={d} />
              <path className={styles.linkFlow} d={d} pathLength={100} />
            </g>
          );
        })}
      </svg>
      <p className={styles.laneText} title={caption}>
        {caption}
      </p>
    </div>
  );
}

/** Every agent's log lines in one place, newest first. Each line starts with its time. */
function Activity({ agents, pickedId }: { agents: readonly AgentView[]; pickedId: string | null }) {
  const lines = agents
    .flatMap((agent) => agent.trace.map((line) => ({ agent, line })))
    .sort((a, b) => b.line.localeCompare(a.line));
  return (
    <Panel className={styles.activity} title="Activity across machines" meta={`${lines.length} log lines · newest first`}>
      <ul className={styles.activityList} aria-label="Activity across machines">
        {lines.map(({ agent, line }, index) => (
          <li key={`${index}-${agent.id}`} data-picked={agent.id === pickedId || undefined}>
            <span>{line.slice(0, 8)}</span>
            <span>{`${agent.name} · ${agent.place}`}</span>
            <span>{line.slice(9)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function AgentPanel({
  agent,
  wide,
  onPipelines,
  onFleet,
}: {
  agent: AgentView;
  wide: boolean;
  onPipelines: (task: SavantTask) => void;
  onFleet: (id: string) => void;
}) {
  const task = agent.task;
  const rows: Array<readonly [string, string]> = [
    ['Machine', agent.place],
    ['Current task', task ? task.title : 'No task assigned'],
  ];
  if (task) {
    rows.push(['Task state', taskStateText(task)]);
    rows.push(['Task time', `${task.elapsed} of ${task.budget}`]);
  }
  rows.push(
    ['Budget used', agent.used === null ? 'Not reported' : `${agent.used} of ${agent.limit}`],
    ['Login', agent.signedIn ? 'Signed in' : 'Signed out'],
    ['Last run', agent.lastRun],
    ['Last error', agent.lastError ?? 'None'],
  );
  if (wide) rows.push(['Tools', agent.tools]);
  return (
    <Panel
      id="harness-inspector"
      className={styles.inspector}
      aria-label="Picked agent"
      title={
        <span className={styles.named}>
          <Mark id={agent.id} state={SPRITE[agent.state]} size={20} />
          <span id="inspector-name">{agent.name}</span>
        </span>
      }
      meta={`${agent.model} · ${agent.place}`}
    >
      <StateChip tone={agent.state}>{agent.stateLabel}</StateChip>
      <KeyValue rows={rows} />
      {task && agent.taskPct !== null ? (
        <Meter label={`${agent.name} task progress`} value={agent.taskPct} />
      ) : null}
      {agent.latestStep ? <p className={styles.step}>{agent.latestStep}</p> : null}
      <div className={styles.actions}>
        {task ? (
          <Btn variant="chosen" onClick={() => onPipelines(task)}>
            Open Pipelines on task
          </Btn>
        ) : (
          <p className={styles.hint}>This agent has no task to open in Pipelines.</p>
        )}
        <Btn onClick={() => onFleet(agent.id)}>Open Fleet</Btn>
      </div>
    </Panel>
  );
}

function PlacePanel({
  place,
  agents,
  tasks,
  links,
  onPick,
  onPipelines,
  onFleet,
}: {
  place: Place;
  agents: readonly AgentView[];
  tasks: readonly SavantTask[];
  links: readonly LinkView[];
  onPick: (pick: Pick) => void;
  onPipelines: (task: SavantTask) => void;
  onFleet: (id: string) => void;
}) {
  const summary = summarizePlace(agents);
  const placeTask = openTaskForPlace(tasks, agents, place);
  const fleetAgent = firstAgentForPlace(agents, place);
  const running = agents.flatMap((agent) =>
    agent.task && agent.task.status === 'in-progress' ? [agent] : [],
  );
  const waits = links.filter((link) => link.from === place || link.to === place);
  const stateWord = summary.needs
    ? `${summary.needs} waiting on you`
    : summary.working
      ? `${summary.working} running`
      : 'No agent running';
  return (
    <Panel
      className={styles.inspector}
      aria-label="Picked place"
      title={place}
      meta={`${summary.agents} agents · ${summary.working} running · ${summary.needs} need you`}
    >
      <StateChip tone={summary.needs ? 'wait' : summary.working ? 'ok' : 'idle'}>{stateWord}</StateChip>
      <KeyValue
        rows={[
          ['Agents', agents.map((agent) => agent.name).join(', ')],
          ['Running tasks', running.length ? running.map((agent) => agent.task!.title).join(' · ') : 'None'],
          ['Budget used', budgetText(summary)],
          ['Cross-place waits', waits.length ? waits.map((link) => link.label).join(' · ') : 'None'],
        ]}
      />
      <SectionTitle>Agents on {place}</SectionTitle>
      <RowList aria-label={`Agents on ${place}`}>
        {agents.map((agent) => (
          <li key={agent.id}>
            <Row
              onClick={() => onPick({ kind: 'agent', id: agent.id })}
              title={
                <span className={styles.named}>
                  <Mark id={agent.id} state={SPRITE[agent.state]} />
                  <span>{agent.name}</span>
                </span>
              }
              trailing={<StateChip tone={agent.state}>{agent.stateLabel}</StateChip>}
              meta={agent.task ? agent.task.title : 'No task assigned'}
            />
          </li>
        ))}
      </RowList>
      <div className={styles.actions}>
        {placeTask ? (
          <Btn variant="chosen" onClick={() => onPipelines(placeTask)}>
            Open Pipelines on task
          </Btn>
        ) : (
          <p className={styles.hint}>No open task on {place} to open in Pipelines.</p>
        )}
        {fleetAgent ? <Btn onClick={() => onFleet(fleetAgent.id)}>Open Fleet</Btn> : null}
      </div>
    </Panel>
  );
}

export function EngineMapView() {
  const { subView, selectEngineTab, openEngineWorkspace } = useStation();
  const { jumpToPipelineWorkspace } = useEngine();
  const { selectHarness, requestFleetControl } = useEngineMap();
  const wide = useWide();
  const workspace = subView === 'workspace';
  const tasks = DEMO_SNAPSHOT.tasks;
  const agents = useMemo(() => buildAgents(tasks), [tasks]);
  const links = useMemo(() => buildLinks(tasks, agents), [tasks, agents]);
  const [picked, setPicked] = useState<Pick>(() => {
    const first = agents.find((agent) => agent.state === 'wait') ?? agents[0];
    return first ? { kind: 'agent', id: first.id } : { kind: 'place', place: 'Mac' };
  });

  const runningTasks = tasks.filter((task) => task.status === 'in-progress');
  const needs = agents.filter((agent) => agent.state === 'wait');
  const pickedAgent = picked.kind === 'agent' ? agents.find((agent) => agent.id === picked.id) : undefined;
  const pickedPlace = picked.kind === 'place' ? picked.place : PLACES[0]!;

  const openPipelines = (task: SavantTask) => {
    jumpToPipelineWorkspace(task.workspace_id, task.task_id);
    selectEngineTab('pipelines');
  };
  const openFleet = (id: string) => {
    selectHarness(id);
    requestFleetControl();
    selectEngineTab('fleet');
  };

  return (
    <>
      <EnginePageHeading
        title="Map"
        facts={
          <>
            {`${PLACES.length} places · ${agents.length} agents · ${runningTasks.length} running · ${needs.length} need you · `}
            <span>Example data</span>
          </>
        }
        sources={[
          {
            id: 'map',
            name: 'Map places and agents',
            tone: 'idle',
            state: 'Sample',
            detail:
              'Example tasks and harness machines shared with the Overview. A place is the machine a harness runs on in the sample; nothing here is a live probe.',
          },
        ]}
        actions={
          workspace ? null : (
            <>
              {needs[0] ? (
                <Btn onClick={() => setPicked({ kind: 'agent', id: needs[0]!.id })}>
                  Needs you <Count>{needs.length}</Count>
                </Btn>
              ) : null}
              <Btn
                data-testid="earth-open-workspace"
                onClick={() => openEngineWorkspace('[data-testid="earth-open-workspace"]')}
              >
                Workspace
              </Btn>
            </>
          )
        }
      />
      <div className={styles.map} data-workspace={workspace || undefined}>
        {workspace ? (
          <div className={styles.workspace}>
            <EngineWorkspacePanel />
          </div>
        ) : (
          <>
            <div className={styles.field} id="harness-dock">
              <LinkLane links={links} />
              <div className={styles.places} id="harness-dock-list">
                {PLACES.map((place) => (
                  <PlaceCard
                    key={place}
                    place={place}
                    agents={agentsOn(agents, place)}
                    tasks={tasks}
                    links={links}
                    picked={picked}
                    wide={wide}
                    onPick={setPicked}
                    onPipelines={openPipelines}
                  />
                ))}
              </div>
              {wide ? <Activity agents={agents} pickedId={pickedAgent?.id ?? null} /> : null}
            </div>
            {pickedAgent ? (
              <AgentPanel agent={pickedAgent} wide={wide} onPipelines={openPipelines} onFleet={openFleet} />
            ) : (
              <PlacePanel
                place={pickedPlace}
                agents={agentsOn(agents, pickedPlace)}
                tasks={tasks}
                links={links}
                onPick={setPicked}
                onPipelines={openPipelines}
                onFleet={openFleet}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}
