import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Verdict } from '../../../components/deck/Frame';
import { Btn, Count, Meta } from '../../../components/kit/kit';
import { useEngineMap } from '../../../data/engineMapStore';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { toolsThatNeedYou } from '../overview/overviewNeeds';
import { useWide } from '../shared/useWide';
import { EngineWorkspacePanel } from '../workspaces/EngineWorkspacePanel';
import { layoutTopology, neighbour, placeTags, type Rect, type Spot } from './forceLayout';
import { agentsOn, buildAgents, buildLinks, PLACES, summarizePlace, type AgentView, type Place } from './mapModel';
import {
  agentTone,
  bandOf,
  buildCalls,
  buildNodes,
  handOvers,
  KIND_WORD,
  passing,
  totalsFor,
  type HandOver,
  type TopoLink,
  type TopoNode,
} from './topologyModel';
import { AgentDetails, LinkDetails, NodeDetails, PlaceDetails, type Shared } from './parts/Details';
import { KindMark } from './parts/KindMark';
import { FlowLayer } from './parts/FlowLayer';
import { Legend } from './parts/Legend';
import { LinkLayer, TagLayer } from './parts/LinkLayer';
import { Mark } from './parts/Mark';
import { named } from './parts/named';
import { RealReads } from './parts/RealReads';
import { SPRITE } from './parts/sprite';
import { useBox, type Box } from './parts/useBox';
import { ActivityPanel, AllLinks, MachinesPanel } from './parts/WideColumn';
import styles from './EngineMapView.module.css';

type Pick = { kind: 'node'; id: string } | { kind: 'place'; place: Place } | { kind: 'link'; id: string };

const HERO_SOURCE: Source = {
  state: 'sample',
  asOf: null,
  reason: 'Example links, traffic and delay: no collector reports them yet.',
};
const NO_LINKS: Source = { ...HERO_SOURCE, reason: 'No link is known, so no line is drawn between the machines.' };
/** Room for the traffic line, so the layout does not depend on the number in it. */
const WIDEST_PASS = '999/min';
const FALLBACK = { width: 840, height: 640 };

function PlaceHead({ place, agents, rect, picked }: { place: Place; agents: readonly AgentView[]; rect: Rect; picked: boolean }) {
  const summary = summarizePlace(agents);
  return (
    <button
      type="button"
      className={styles.placePick}
      style={{ left: rect.x, top: rect.y, width: rect.w }}
      aria-pressed={picked}
      {...named('map.pickPlace', place)}
    >
      <span className={styles.placeName}>{place}</span>
      <Meta>{`${summary.agents} agents · ${summary.working} running · ${summary.needs} need you`}</Meta>
    </button>
  );
}

function GraphNode({
  node,
  spot,
  passes,
  picked,
  near,
}: {
  node: TopoNode;
  spot: Spot;
  passes: string | null;
  picked: boolean;
  near: boolean;
}) {
  const { agent } = node;
  const role = agent
    ? {
        role: 'option',
        'aria-selected': picked,
        'data-harness-id': agent.id,
        'data-agent': agent.id,
        'data-state': agent.state,
      }
    : { 'aria-pressed': picked, tabIndex: -1 };
  return (
    <button
      type="button"
      className={styles.node}
      style={{ left: spot.left, top: spot.top, width: spot.w, height: spot.h }}
      title={`${KIND_WORD[node.kind]} on ${node.place}`}
      data-node={node.id}
      data-kind={node.kind}
      data-tone={agent ? agentTone(agent) : undefined}
      data-near={near || undefined}
      {...role}
      {...named('map.pick', node.id)}
    >
      {agent ? (
        <span className={styles.agentMark} style={{ width: spot.mark, height: spot.mark }}>
          <Mark id={agent.id} state={SPRITE[agent.state]} />
        </span>
      ) : (
        <KindMark kind={node.kind as Exclude<TopoNode['kind'], 'agent'>} size={spot.mark} />
      )}
      <span className={styles.nodeName}>{node.name}</span>
      {agent ? (
        <span className={styles.word} data-tone={agent.state}>
          <Verdict signal={{ tone: agentTone(agent), word: agent.stateLabel }} />
        </span>
      ) : null}
      {passes ? <Meta className={styles.passes}>{passes}</Meta> : null}
    </button>
  );
}

/** The hero: every machine with what runs on it, and a link for each pair that talks. */
function Topology({
  box: { width, height },
  nodes,
  agents,
  links,
  hands,
  picked,
  wide,
}: {
  box: Box;
  nodes: readonly TopoNode[];
  agents: readonly AgentView[];
  links: readonly TopoLink[];
  hands: readonly HandOver[];
  picked: Pick;
  wide: boolean;
}) {
  // A cut link keeps its place in the layout, so nothing jumps when it drops.
  const shape = links.map((link) => link.id).join('|');
  const { places, spots } = useMemo(() => {
    const pairs = (shape ? shape.split('|') : []).map((id) => {
      const [from, to] = id.split('>');
      return { from: from!, to: to! };
    });
    return layoutTopology(
      nodes.map((node) => ({
        ...node,
        words: [...(node.agent ? [node.agent.stateLabel] : []), ...(wide ? [WIDEST_PASS] : [])],
      })),
      pairs,
      width,
      height,
    );
  }, [nodes, shape, wide, width, height]);

  const pickedNode = picked.kind === 'node' ? picked.id : null;
  const pickedLink = picked.kind === 'link' ? picked.id : null;
  const pickedPlace = picked.kind === 'place' ? picked.place : null;
  // Lit: the links of the picked thing. For a machine these are the links over its border.
  const lit = useMemo(() => {
    const inside = new Set(
      nodes.filter((node) => node.id === pickedNode || node.place === pickedPlace).map((node) => node.id),
    );
    return new Set(
      links
        .filter((link) => link.id === pickedLink || inside.has(link.from) !== inside.has(link.to))
        .map((link) => link.id),
    );
  }, [links, nodes, pickedLink, pickedNode, pickedPlace]);
  const near = new Set(links.filter((link) => lit.has(link.id)).flatMap((link) => [link.from, link.to]));

  const tags = useMemo(() => {
    const wanted = links.flatMap((link) => {
      const from = spots.get(link.from);
      const to = spots.get(link.to);
      const band = bandOf(link);
      if (!from || !to) return [];
      if (band === 'down') return [{ id: link.id, from, to, text: '× dropped', must: true }];
      if (band === 'slow') return [{ id: link.id, from, to, text: `◆ slow ${link.delay} ms`, must: true }];
      if (!lit.has(link.id) || link.delay === null) return [];
      return [{ id: link.id, from, to, text: `${link.delay} ms`, must: false }];
    });
    const taken: Rect[] = [...spots.values()].map(({ left, top, w, h }) => ({ x: left, y: top, w, h }));
    for (const { x, y } of Object.values(places)) taken.push({ x, y, w: 272, h: 44 });
    // The words that must be seen choose their place first.
    return placeTags(wanted.sort((a, b) => Number(b.must) - Number(a.must)), taken);
  }, [links, lit, places, spots]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = event.target instanceof HTMLElement ? event.target.dataset.node : undefined;
    const from = at === undefined ? undefined : spots.get(at);
    if (!from || event.altKey || event.ctrlKey || event.metaKey) return;
    const next = neighbour(event.key, from, [...spots].map(([id, { x, y }]) => ({ id, x, y })));
    if (next === null) return;
    event.preventDefault();
    event.currentTarget.querySelector<HTMLElement>(`[data-node="${CSS.escape(next)}"]`)?.focus();
  };

  const draw = (node: TopoNode) => {
    const spot = spots.get(node.id);
    if (!spot) return null;
    const passes = passing(totalsFor(links, new Set([node.id])));
    return (
      <GraphNode
        node={node}
        spot={spot}
        passes={wide ? (passes === null ? '—' : `${passes}/min`) : null}
        picked={pickedNode === node.id}
        near={near.has(node.id)}
      />
    );
  };

  return (
    <div className={styles.graph} onKeyDown={onKeyDown}>
      <LinkLayer
        width={width}
        height={height}
        places={places}
        spots={spots}
        links={links}
        hands={hands}
        lit={lit}
        pickedLink={pickedLink}
        pickedPlace={pickedPlace}
      />
      <FlowLayer links={links} hands={hands} spots={spots} lit={lit} />
      <TagLayer width={width} height={height} links={links} tags={tags} />
      <div id="harness-dock-list">
        {PLACES.map((place) => {
          const own = nodes.filter((node) => node.place === place);
          return (
            <section key={place} data-place={place} aria-label={`What runs on ${place}`}>
              <PlaceHead
                place={place}
                agents={agentsOn(agents, place)}
                rect={places[place]}
                picked={picked.kind === 'place' && picked.place === place}
              />
              <ul role="listbox" aria-label={`${place} agents`}>
                {own.map((node) => (node.agent ? <li key={node.id} role="presentation">{draw(node)}</li> : null))}
              </ul>
              <ul aria-label={`${place} services, containers and tools`}>
                {own.map((node) => (node.agent ? null : <li key={node.id}>{draw(node)}</li>))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function EngineMapView() {
  const { subView, selectEngineTab, openEngineWorkspace } = useStation();
  const { jumpToPipelineWorkspace } = useEngine();
  const { selectHarness, requestFleetControl } = useEngineMap();
  const wide = useWide();
  const [field, box] = useBox<HTMLDivElement>(FALLBACK);
  const workspace = subView === 'workspace';
  const tasks = DEMO_SNAPSHOT.tasks;
  const agents = useMemo(() => buildAgents(tasks), [tasks]);
  const nodes = useMemo(() => buildNodes(agents), [agents]);
  const waits = useMemo(() => buildLinks(tasks, agents), [tasks, agents]);
  const hands = useMemo(
    () => handOvers(waits, (id) => tasks.find((task) => task.task_id === id)?.harness),
    [waits, tasks],
  );
  const [cuts, setCuts] = useState<ReadonlySet<string>>(() => new Set());
  const links = useMemo(() => buildCalls(cuts), [cuts]);
  const [picked, setPicked] = useState<Pick>(() => {
    const first = agents.find((agent) => agent.state === 'wait') ?? agents[0];
    return first ? { kind: 'node', id: first.id } : { kind: 'place', place: 'Mac' };
  });

  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const waiting = toolsThatNeedYou();
  const needs = agents.filter((agent) => waiting.has(agent.id));
  const firstNeed = needs[0]?.id;

  const actions = useMemo(() => {
    const nameOf = (id: string) => byId.get(id)?.name ?? id;
    const linkOf = (id: string) => links.find((link) => link.id === id);
    const say = (id: string) => {
      const link = linkOf(id);
      return link ? `${nameOf(link.from)} to ${nameOf(link.to)}` : id;
    };
    const noLink = (id: string) => (linkOf(id) ? null : `No link is called "${id}"`);
    const pick: NamedAction = {
      name: 'map.pick',
      label: (id) => `Show ${nameOf(id)} on the Topology`,
      blocked: (id) => (byId.has(id) ? null : `Nothing on the Topology is called "${id}"`),
      run: (id) => setPicked({ kind: 'node', id }),
    };
    const pickPlace: NamedAction = {
      name: 'map.pickPlace',
      label: (place) => `Show the machine ${place}`,
      blocked: (place) => (PLACES.some((name) => name === place) ? null : `No machine is called "${place}"`),
      run: (place) => setPicked({ kind: 'place', place: place as Place }),
    };
    const pickLink: NamedAction = {
      name: 'map.pickLink',
      label: (id) => `Show the link ${say(id)}`,
      blocked: noLink,
      run: (id) => setPicked({ kind: 'link', id }),
    };
    const needsYou: NamedAction = {
      name: 'map.needsYou',
      label: () => 'Show the first agent that needs you',
      blocked: () => (firstNeed ? null : 'No agent needs you'),
      run: () => {
        if (firstNeed) setPicked({ kind: 'node', id: firstNeed });
      },
    };
    const openWorkspace: NamedAction = {
      name: 'map.openWorkspace',
      label: () => 'Open the workspace sheet',
      // Opening it twice would forget where the focus has to go back to.
      blocked: () => (workspace ? 'The workspace sheet is already open' : null),
      run: () => openEngineWorkspace('[data-testid="earth-open-workspace"]'),
    };
    const pipelines: NamedAction = {
      name: 'map.openPipelines',
      label: (id) => `Open Pipelines on ${tasks.find((task) => task.task_id === id)?.title ?? id}`,
      blocked: (id) => (tasks.some((task) => task.task_id === id) ? null : `No task is called "${id}"`),
      run: (id) => {
        const task = tasks.find((item) => item.task_id === id);
        if (!task) return;
        jumpToPipelineWorkspace(task.workspace_id, task.task_id);
        selectEngineTab('pipelines');
      },
    };
    const fleet: NamedAction = {
      name: 'map.openFleet',
      label: (id) => `Open Fleet on ${nameOf(id)}`,
      blocked: (id) => (byId.get(id)?.agent ? null : `No agent is called "${id}"`),
      run: (id) => {
        selectHarness(id);
        requestFleetControl();
        selectEngineTab('fleet');
      },
    };
    const cut: NamedAction = {
      name: 'map.cutLink',
      label: (id) => `Try the example without the link ${say(id)}. Nothing real is cut`,
      blocked: (id) => noLink(id) ?? (linkOf(id)?.down ? 'This link is already down' : null),
      run: (id) => {
        setCuts((old) => new Set(old).add(id));
        setPicked({ kind: 'link', id });
      },
    };
    const restore: NamedAction = {
      name: 'map.restoreLink',
      label: (id) => `Put the example link ${say(id)} back`,
      blocked: (id) => noLink(id) ?? (linkOf(id)?.cut ? null : 'This link was not cut here'),
      run: (id) => setCuts((old) => new Set([...old].filter((item) => item !== id))),
    };
    return { pick, pickPlace, pickLink, needsYou, openWorkspace, pipelines, fleet, cut, restore };
  }, [
    byId,
    firstNeed,
    jumpToPipelineWorkspace,
    links,
    openEngineWorkspace,
    requestFleetControl,
    selectEngineTab,
    selectHarness,
    tasks,
    workspace,
  ]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);

  const running = tasks.filter((task) => task.status === 'in-progress').length;
  const cutLinks = links.filter((link) => link.cut);
  const shared: Shared = { nodes: byId, links, actions };
  const pickedNode = picked.kind === 'node' ? byId.get(picked.id) : undefined;
  const pickedLink = picked.kind === 'link' ? links.find((link) => link.id === picked.id) : undefined;

  const details = () => {
    if (pickedLink) return <LinkDetails {...shared} link={pickedLink} />;
    if (pickedNode?.agent) return <AgentDetails {...shared} node={pickedNode} agent={pickedNode.agent} wide={wide} />;
    if (pickedNode && pickedNode.kind !== 'agent') {
      return <NodeDetails {...shared} node={{ ...pickedNode, kind: pickedNode.kind }} />;
    }
    const place = picked.kind === 'place' ? picked.place : PLACES[0]!;
    return <PlaceDetails {...shared} place={place} agents={agentsOn(agents, place)} tasks={tasks} waits={waits} />;
  };

  return (
    <>
      <EnginePageHeading
        title="Topology"
        facts={
          <>
            {`${PLACES.length} places · ${agents.length} agents · ${running} running · ${needs.length} need you · `}
            <span>Example data</span>
          </>
        }
        sources={[
          {
            id: 'map',
            name: 'Topology places, links and agents',
            tone: 'idle',
            state: 'Sample',
            detail:
              'Example tasks and harness machines shared with the Overview, and example links between them. A place is the machine a harness runs on in the sample; nothing in the graph is a live probe.',
          },
        ]}
        actions={
          workspace ? null : (
            <>
              {needs.length ? (
                <Btn action={actions.needsYou}>
                  Needs you <Count>{needs.length}</Count>
                </Btn>
              ) : null}
              <Btn data-testid="earth-open-workspace" action={actions.openWorkspace}>
                Workspace
              </Btn>
            </>
          )
        }
      />
      <div className={styles.map} data-workspace={workspace || undefined}>
        {workspace ? (
          // The sheet covers the whole tab. Under it the graph would keep moving, and Tab would stop on what nobody sees.
          <div className={styles.workspace}>
            <EngineWorkspacePanel />
          </div>
        ) : (
          <>
            <Panel hero title="Where it runs and what talks to what" source={links.length ? HERO_SOURCE : NO_LINKS} className={styles.hero}>
              <Legend />
              <div ref={field} className={styles.field} id="harness-dock">
                {box ? (
                  <Topology
                    box={box}
                    nodes={nodes}
                    agents={agents}
                    links={links}
                    hands={hands}
                    picked={picked}
                    wide={wide}
                  />
                ) : null}
              </div>
              <p className={styles.waits} title={waits.map((link) => link.label).join(' · ')}>
                {waits.length
                  ? waits.map((link) => link.label).join(' · ')
                  : 'No task waits on a task running on another place.'}
              </p>
            </Panel>
            {wide ? (
              <div className={styles.column}>
                <MachinesPanel agents={agents} tasks={tasks} />
                <ActivityPanel agents={agents} pickedId={pickedNode?.agent?.id ?? null} />
              </div>
            ) : null}
            <div className={styles.rail}>
              {details()}
              {wide ? <AllLinks links={links} nodes={byId} pickedLink={pickedLink?.id ?? null} /> : null}
              <RealReads />
            </div>
          </>
        )}
        <p className="sr-only" role="status">
          {cutLinks.length
            ? `Cut in the example: ${cutLinks.map((link) => `${byId.get(link.from)?.name} to ${byId.get(link.to)?.name}`).join(', ')}`
            : ''}
        </p>
      </div>
    </>
  );
}
