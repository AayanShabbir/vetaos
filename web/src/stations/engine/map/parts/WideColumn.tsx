import { Panel } from '../../../../components/deck';
import { Verdict } from '../../../../components/deck/Frame';
import { DataTable, KeyValue, Meta, Row, RowList, SectionTitle, StateChip } from '../../../../components/kit/kit';
import { canonicalHarnessName } from '../../../../data/harnesses';
import type { SavantTask } from '../../../../data/savant';
import { pressAction } from '../../../../actions/namedActions';
import { MACHINE_FACTS } from '../../fleet/fleetOverview';
import { useMacStatus } from '../../shared/useMacStatus';
import {
  agentsOn,
  budgetText,
  PLACES,
  summarizePlace,
  tasksOnPlace,
  taskStateText,
  taskTone,
  type AgentView,
  type Place,
} from '../mapModel';
import { BAND_SIGNAL, bandOf, byTrouble, type TopoLink, type TopoNode } from '../topologyModel';
import { SAMPLE } from './Details';
import { named } from './named';
import styles from '../EngineMapView.module.css';

function MachineWork({ place, agents, tasks }: { place: Place; agents: readonly AgentView[]; tasks: readonly SavantTask[] }) {
  const work = tasksOnPlace(tasks, agents, place);
  const machine = MACHINE_FACTS.find((fact) => fact.id === place);
  const mac = useMacStatus(place === 'Mac');
  return (
    <section className={styles.machine} data-machine={place} aria-label={`Work and services on ${place}`}>
      <header>
        <strong>{place}</strong>
        <Meta>{machine?.role}</Meta>
        <Meta>{`Budget used ${budgetText(summarizePlace(agentsOn(agents, place)))}`}</Meta>
      </header>
      <div>
        <SectionTitle>Work on this machine</SectionTitle>
        {work.length ? (
          <RowList aria-label={`Work on ${place}`}>
            {work.map((task) => (
              <li key={task.task_id}>
                <Row
                  {...named('map.openPipelines', task.task_id)}
                  title={task.title}
                  trailing={
                    <span className={styles.workFacts}>
                      <Meta>{canonicalHarnessName(task.harness)}</Meta>
                      <StateChip tone={taskTone(task)}>{taskStateText(task)}</StateChip>
                    </span>
                  }
                />
              </li>
            ))}
          </RowList>
        ) : (
          <Meta>No sample tasks on this machine.</Meta>
        )}
      </div>
      {machine ? (
        <div>
          <SectionTitle>Services</SectionTitle>
          <KeyValue
            rows={[
              // The one real reading in this SAMPLE panel says so itself, and it ends in its own time.
              mac ? ['Read on this Mac', mac] : ['Known', machine.known],
              ['Services', machine.services],
              ...(machine.note ? ([['Note', machine.note]] as const) : []),
            ]}
          />
        </div>
      ) : null}
    </section>
  );
}

export function MachinesPanel({ agents, tasks }: { agents: readonly AgentView[]; tasks: readonly SavantTask[] }) {
  return (
    <Panel title="Work and services by machine" source={SAMPLE} className={styles.machines}>
      {PLACES.map((place) => (
        <MachineWork key={place} place={place} agents={agents} tasks={tasks} />
      ))}
    </Panel>
  );
}

/** Every agent's log lines in one place, newest first. Each line starts with its time. */
export function ActivityPanel({ agents, pickedId }: { agents: readonly AgentView[]; pickedId: string | null }) {
  const lines = agents
    .flatMap((agent) => agent.trace.map((line) => ({ agent, line })))
    .sort((a, b) => b.line.localeCompare(a.line));
  return (
    <Panel title="Activity across machines" source={SAMPLE} className={styles.activity}>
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

/** The whole graph as a table, with the trouble on top. */
export function AllLinks({
  links,
  nodes,
  pickedLink,
}: {
  links: readonly TopoLink[];
  nodes: ReadonlyMap<string, TopoNode>;
  pickedLink: string | null;
}) {
  const name = (id: string) => nodes.get(id)?.name ?? id;
  return (
    <Panel
      title={links.length ? `All ${links.length} links, trouble first` : 'All links'}
      source={SAMPLE}
      className={links.length ? styles.allLinks : styles.reads}
    >
      {links.length ? (
        <div className={styles.tableBox}>
          <DataTable
            label="All links"
            rows={[...links].sort(byTrouble)}
            rowKey={(link) => link.id}
            selectedKey={pickedLink}
            onSelect={(id) => {
              pressAction('map.pickLink', id);
            }}
            columns={[
              { key: 'from', label: 'From', render: (link) => name(link.from) },
              { key: 'to', label: 'To', render: (link) => name(link.to) },
              { key: 'calls', label: 'Calls/min', render: (link) => link.calls ?? '—' },
              { key: 'delay', label: 'Delay ms', render: (link) => link.delay ?? '—' },
              { key: 'state', label: 'State', render: (link) => <Verdict signal={BAND_SIGNAL[bandOf(link)]} /> },
            ]}
          />
        </div>
      ) : (
        <Meta>No link is known, so there is nothing to list.</Meta>
      )}
    </Panel>
  );
}
