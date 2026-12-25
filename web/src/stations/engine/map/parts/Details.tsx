import type { ReactNode } from 'react';
import type { NamedAction } from '../../../../actions/namedActions';
import { BigNumber, Panel, Spark, type Source } from '../../../../components/deck';
import { Verdict } from '../../../../components/deck/Frame';
import { Btn, KeyValue, Meta, Meter, Row, RowList, SectionTitle, StateChip } from '../../../../components/kit/kit';
import type { SavantTask } from '../../../../data/savant';
import { MACHINE_FACTS } from '../../fleet/fleetOverview';
import {
  budgetText,
  firstAgentForPlace,
  openTaskForPlace,
  summarizePlace,
  taskStateText,
  type AgentView,
  type LinkView,
  type Place,
} from '../mapModel';
import {
  agentTone,
  BAND_SIGNAL,
  bandOf,
  byTrouble,
  KIND_WORD,
  lostWithout,
  passing,
  totalsFor,
  type TopoLink,
  type TopoNode,
} from '../topologyModel';
import { SAMPLE_MINUTES, sampleHistory } from '../topologySample';
import { KindMark } from './KindMark';
import { Mark } from './Mark';
import { named } from './named';
import { SPRITE } from './sprite';
import { useBox } from './useBox';
import styles from '../EngineMapView.module.css';

export const SAMPLE: Source = { state: 'sample', asOf: null };

export interface MapActions {
  pipelines: NamedAction;
  fleet: NamedAction;
  cut: NamedAction;
  restore: NamedAction;
}

export interface Shared {
  nodes: ReadonlyMap<string, TopoNode>;
  links: readonly TopoLink[];
  actions: MapActions;
}

function Frame({
  label,
  title,
  id,
  mark,
  name,
  nameId,
  note,
  state,
  children,
  actions,
}: {
  label: string;
  title: string;
  id?: string;
  mark?: ReactNode;
  name: string;
  nameId?: string;
  note: ReactNode;
  state: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Panel id={id} title={title} source={SAMPLE} aria-label={label} aria-labelledby={undefined} className={styles.details}>
      <div className={styles.detailHead}>
        {mark}
        <span id={nameId} className={styles.detailName}>
          {name}
        </span>
        <Meta className={styles.detailNote}>{note}</Meta>
        {state}
      </div>
      <div className={styles.detailBody}>{children}</div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </Panel>
  );
}

const CHART = { least: 28, most: 320, words: 48 };

/** The history of what passes. It takes the height the panel has left, so a short panel has no empty floor. */
function History({ seed, usual, now }: { seed: string; usual: number; now: number | null }) {
  const [ref, box] = useBox<HTMLDivElement>({ width: 320, height: CHART.least + CHART.words });
  const height = Math.min(CHART.most, Math.max(CHART.least, (box?.height ?? 0) - CHART.words));
  return (
    <div ref={ref} className={styles.history}>
      <Spark
        label="Calls a minute, usual range shaded"
        usual={[Math.round(usual * 0.8), Math.round(usual * 1.2)]}
        values={sampleHistory(seed, usual, now)}
        over={`${SAMPLE_MINUTES} min`}
        height={height}
      />
    </div>
  );
}

/** Only the figures that have a link behind them: an agent that nothing calls gets no "0 in". */
function Figures({ links, inside, seed }: { links: readonly TopoLink[]; inside: ReadonlySet<string>; seed: string }) {
  const totals = totalsFor(links, inside);
  const own = links.filter((link) => inside.has(link.from) !== inside.has(link.to));
  if (!own.length) return null;
  return (
    <>
      <div className={styles.figures}>
        {own.some((link) => inside.has(link.to)) ? <BigNumber label="Calls in" value={totals.in} unit="/min" /> : null}
        {own.some((link) => inside.has(link.from)) ? <BigNumber label="Calls out" value={totals.out} unit="/min" /> : null}
        <BigNumber label="Slowest reply" value={totals.slowest} unit="ms" />
      </div>
      {totals.down ? (
        <Meta>{totals.down === 1 ? '1 dropped link is not counted' : `${totals.down} dropped links are not counted`}</Meta>
      ) : null}
      <History seed={seed} usual={totals.usual} now={passing(totals)} />
    </>
  );
}

/** The figures of a link in words. A link with no reply says so and shows no 0. */
export function LinkFacts({ link }: { link: TopoLink }) {
  const band = bandOf(link);
  if (band === 'down' || band === 'quiet') return <Verdict signal={BAND_SIGNAL[band]} />;
  return (
    <span className={styles.linkFacts}>
      {band === 'slow' ? <Verdict signal={BAND_SIGNAL.slow} /> : null}
      <span>{`${link.calls}/min`}</span>
      <span>{`${link.delay} ms`}</span>
    </span>
  );
}

function LinkRows({ of, links, nodes }: { of: TopoNode } & Pick<Shared, 'links' | 'nodes'>) {
  const own = links.filter((link) => link.from === of.id || link.to === of.id).sort(byTrouble);
  if (!own.length) return <Meta>Nothing talks to {of.name} in the example.</Meta>;
  return (
    <RowList aria-label={`Links of ${of.name}`}>
      {own.map((link) => {
        const calls = link.from === of.id;
        const other = nodes.get(calls ? link.to : link.from);
        return (
          <li key={link.id}>
            <Row
              {...named('map.pickLink', link.id)}
              title={
                <>
                  <span aria-hidden="true">{calls ? '→ ' : '← '}</span>
                  <span className="sr-only">{calls ? 'calls ' : 'called by '}</span>
                  {other?.name ?? 'not known'}
                  {other && other.place !== of.place ? <Meta> {other.place}</Meta> : null}
                </>
              }
              trailing={<LinkFacts link={link} />}
            />
          </li>
        );
      })}
    </RowList>
  );
}

export function AgentDetails({ node, agent, wide, nodes, links, actions }: Shared & { node: TopoNode; agent: AgentView; wide: boolean }) {
  const { task } = agent;
  const taskRows: Array<readonly [string, ReactNode]> = [['Current task', task ? task.title : 'No task assigned']];
  if (task) {
    taskRows.push(['Task state', taskStateText(task)]);
    taskRows.push(['Task time', `${task.elapsed} of ${task.budget}`]);
  }
  const rows: Array<readonly [string, ReactNode]> = [
    ['Budget used', agent.used === null ? 'Not reported' : `${agent.used} of ${agent.limit}`],
    ['Login', agent.signedIn ? 'Signed in' : 'Signed out'],
    ['Last run', agent.lastRun],
    ['Last error', agent.lastError ?? 'None'],
  ];
  if (wide) {
    rows.push(['Context', agent.contextPct === null ? 'Not reported' : `${agent.contextPct}%`]);
    rows.push(['Queue', agent.queue ?? 'Not reported']);
    rows.push(['Tools', agent.tools]);
  }
  return (
    <Frame
      id="harness-inspector"
      label="Picked agent"
      title="Agent"
      mark={<Mark id={agent.id} state={SPRITE[agent.state]} size={20} />}
      name={agent.name}
      nameId="inspector-name"
      note={`${agent.model} · runs on ${agent.place}`}
      state={<Verdict signal={{ tone: agentTone(agent), word: agent.stateLabel }} />}
      actions={
        <>
          {task ? (
            <Btn variant="chosen" action={actions.pipelines} arg={task.task_id}>
              Open Pipelines on task
            </Btn>
          ) : (
            <p className={styles.hint}>This agent has no task to open in Pipelines.</p>
          )}
          <Btn action={actions.fleet} arg={agent.id}>
            Open Fleet
          </Btn>
        </>
      }
    >
      <Figures key={node.id} links={links} inside={new Set([node.id])} seed={node.id} />
      <LinkRows of={node} links={links} nodes={nodes} />
      <KeyValue rows={taskRows} />
      {task && agent.taskPct !== null ? <Meter label={`${agent.name} task progress`} value={agent.taskPct} /> : null}
      <KeyValue rows={rows} />
      {agent.latestStep ? <p className={styles.step}>{agent.latestStep}</p> : null}
    </Frame>
  );
}

const HEALTH: Record<Exclude<TopoNode['kind'], 'agent'>, string> = {
  service: 'Unknown: no health check reports here',
  container: 'Unknown: nothing reads the container host yet',
  tool: 'Unknown: a tool runs only inside a call',
};

export function NodeDetails({ node, nodes, links }: Shared & { node: TopoNode & { kind: Exclude<TopoNode['kind'], 'agent'> } }) {
  return (
    <Frame
      label="Picked node"
      title={KIND_WORD[node.kind]}
      mark={<KindMark kind={node.kind} size={20} />}
      name={node.name}
      note={`Runs on ${node.place}`}
      state={null}
    >
      <Figures key={node.id} links={links} inside={new Set([node.id])} seed={node.id} />
      <LinkRows of={node} links={links} nodes={nodes} />
      <KeyValue
        rows={[
          ['Health', HEALTH[node.kind]],
          ...(node.parts ? ([['Holds', node.parts.join(' · ')]] as const) : []),
        ]}
      />
    </Frame>
  );
}

export function LinkDetails({ link, nodes, links, actions }: Shared & { link: TopoLink }) {
  const from = nodes.get(link.from);
  const to = nodes.get(link.to);
  if (!from || !to) return null;
  const lost = lostWithout(link.id, links);
  const nameOf = (id: string) => nodes.get(id)?.name ?? id;
  return (
    <Frame
      label="Picked link"
      title="Link"
      name={`${from.name} → ${to.name}`}
      note={from.place === to.place ? `Stays on ${from.place}` : `Crosses from ${from.place} to ${to.place}`}
      state={<Verdict signal={BAND_SIGNAL[bandOf(link)]} />}
      actions={
        link.cut ? (
          <Btn variant="chosen" action={actions.restore} arg={link.id}>
            Restore this link
          </Btn>
        ) : link.down ? (
          <p className={styles.hint}>It is already down, so there is nothing to cut.</p>
        ) : (
          <Btn action={actions.cut} arg={link.id}>
            Try without this link
          </Btn>
        )
      }
    >
      <div className={styles.figures} key={link.id}>
        <BigNumber label="Calls" value={link.calls} unit="/min" />
        <BigNumber label="Delay" value={link.delay} unit="ms" />
      </div>
      <History key={`${link.id} calls`} seed={link.id} usual={link.usual} now={link.calls} />
      {link.down ? <KeyValue rows={[['Why it is down', link.down]]} /> : null}
      <SectionTitle>{link.down ? 'Cannot get through now' : 'Without this link'}</SectionTitle>
      {lost.length ? (
        <RowList aria-label={link.down ? 'Cannot get through now' : 'Without this link'}>
          {lost.map(({ id, lost: targets }) => (
            <li key={id}>
              <Row
                {...named('map.pick', id)}
                title={nameOf(id)}
                trailing={<Meta>{targets.length === 1 ? 'loses 1' : `loses ${targets.length}`}</Meta>}
                meta={targets.map(nameOf).join(', ')}
              />
            </li>
          ))}
        </RowList>
      ) : (
        <Meta>Everything still has another way.</Meta>
      )}
    </Frame>
  );
}

export function PlaceDetails({
  place,
  agents,
  tasks,
  waits,
  nodes,
  links,
  actions,
}: Shared & { place: Place; agents: readonly AgentView[]; tasks: readonly SavantTask[]; waits: readonly LinkView[] }) {
  const summary = summarizePlace(agents);
  const placeTask = openTaskForPlace(tasks, agents, place);
  const fleetAgent = firstAgentForPlace(agents, place);
  const running = agents.filter((agent) => agent.task?.status === 'in-progress');
  const own = waits.filter((link) => link.from === place || link.to === place);
  const machine = MACHINE_FACTS.find((fact) => fact.id === place);
  const inside = new Set([...nodes.values()].filter((node) => node.place === place).map((node) => node.id));
  const word = summary.needs
    ? `${summary.needs} waiting on you`
    : summary.working
      ? `${summary.working} running`
      : 'No agent running';
  return (
    <Frame
      label="Picked place"
      title="Machine"
      name={place}
      note={`${machine?.role ?? 'Role not known'} · ${inside.size} things run here`}
      state={<Verdict signal={{ tone: summary.needs ? 'wait' : summary.working ? 'run' : 'idle', word }} />}
      actions={
        <>
          {placeTask ? (
            <Btn variant="chosen" action={actions.pipelines} arg={placeTask.task_id}>
              Open Pipelines on task
            </Btn>
          ) : (
            <p className={styles.hint}>No open task on {place} to open in Pipelines.</p>
          )}
          {fleetAgent ? (
            <Btn action={actions.fleet} arg={fleetAgent.id}>
              Open Fleet
            </Btn>
          ) : null}
        </>
      }
    >
      <Figures key={place} links={links} inside={inside} seed={place} />
      <SectionTitle>Agents on {place}</SectionTitle>
      <RowList aria-label={`Agents on ${place}`}>
        {agents.map((agent) => (
          <li key={agent.id}>
            <Row
              {...named('map.pick', agent.id)}
              title={agent.name}
              trailing={<Verdict signal={{ tone: agentTone(agent), word: agent.stateLabel }} />}
              meta={agent.task ? agent.task.title : 'No task assigned'}
            />
          </li>
        ))}
      </RowList>
      <KeyValue
        rows={[
          ['Running tasks', running.length ? running.map((agent) => agent.task!.title).join(' · ') : 'None'],
          ['Budget used', budgetText(summary)],
          ['Cross-place waits', own.length ? own.map((link) => link.label).join(' · ') : 'None'],
        ]}
      />
      {summary.needs ? null : <StateChip>Nothing here waits for you</StateChip>}
    </Frame>
  );
}
