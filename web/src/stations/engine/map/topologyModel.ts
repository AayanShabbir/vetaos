import type { DeckTone, Signal } from '../../../components/deck';
import { HARNESS_PROVENANCE } from '../../../data/engineProvenance';
import { MACHINE_FACTS } from '../fleet/fleetOverview';
import type { AgentView, LinkView, Place } from './mapModel';
import { harnessIdOf, PLACES } from './mapModel';
import { SAMPLE_CALLS, SAMPLE_CONTAINERS, type SampleCall } from './topologySample';

export type NodeKind = 'agent' | 'service' | 'container' | 'tool';

export interface TopoNode {
  id: string;
  kind: NodeKind;
  name: string;
  place: Place;
  agent?: AgentView;
  /** What a tool group holds, by the names the agents' own records use. */
  parts?: readonly string[];
}

export interface TopoLink {
  id: string;
  from: string;
  to: string;
  /** Null while the link is down: nothing measured it, so it is not 0. */
  calls: number | null;
  /** What passes while the link is up. */
  usual: number;
  /** Null when there is no reply to time. It is never 0. */
  delay: number | null;
  /** Why it is down, or null while it is up. */
  down: string | null;
  /** Down because the owner cut it here, in the sample. */
  cut: boolean;
}

export const KIND_WORD: Record<NodeKind, string> = {
  agent: 'Agent',
  service: 'Service',
  container: 'Container',
  tool: 'Tool',
};

const TOOL_GROUPS: ReadonlyArray<{ id: string; name: string; parts: readonly string[] }> = [
  { id: 'files', name: 'Files', parts: ['read_file', 'write_file', 'edit_file'] },
  { id: 'shell', name: 'Shell', parts: ['run_command'] },
  { id: 'checks', name: 'Checks', parts: ['verify_gate', 'lint_check', 'test_runner'] },
  { id: 'dispatch', name: 'Dispatch', parts: ['run_workflow', 'invoke_subagent', 'send_message'] },
  { id: 'local-model', name: 'Local model', parts: ['local_infer'] },
];

const list = (text: string) => text.split(' · ').filter((part) => part && part !== '—');
const slug = (text: string) => text.toLowerCase().replaceAll(' ', '-');

/** Everything that runs somewhere: agents, services, containers, and the tools each machine's agents use. */
export function buildNodes(agents: readonly AgentView[]): TopoNode[] {
  return PLACES.flatMap((place) => {
    const own = agents.filter((agent) => agent.place === place);
    const services = list(MACHINE_FACTS.find((fact) => fact.id === place)?.services ?? '');
    const used = new Set(own.flatMap((agent) => list(agent.tools)));
    const tools = TOOL_GROUPS.flatMap((group) => {
      const parts = group.parts.filter((part) => used.has(part));
      return parts.length ? [{ ...group, parts }] : [];
    });
    return [
      ...own.map((agent): TopoNode => ({ id: agent.id, kind: 'agent', name: agent.name, place, agent })),
      ...services.map((name): TopoNode => {
        // A hosted service has the name of its maker, which can also be the name of an agent.
        const full = place === 'Cloud' ? `${name} API` : name;
        return { id: slug(full), kind: 'service', name: full, place };
      }),
      ...SAMPLE_CONTAINERS.filter((item) => item.place === place).map(
        ({ id, name }): TopoNode => ({ id, kind: 'container', name, place }),
      ),
      ...tools.map(
        ({ id, name, parts }): TopoNode => ({ id: `${slug(place)}-${id}`, kind: 'tool', name, place, parts }),
      ),
    ];
  });
}

const RECORDED_DELAY = new Map(
  HARNESS_PROVENANCE.map((record) => [record.id, Number.parseInt(record.sampleLatency, 10)]),
);

function delayOf({ from, delay }: SampleCall): number | null {
  if (delay !== 'agent') return delay;
  const recorded = RECORDED_DELAY.get(from);
  return recorded === undefined || Number.isNaN(recorded) ? null : recorded;
}

export const CUT_REASON = 'You cut it here, in the example';

/** The links as they are now. A link that is down has no traffic and no delay to read. */
export function buildCalls(cuts: ReadonlySet<string>, calls: readonly SampleCall[] = SAMPLE_CALLS): TopoLink[] {
  return calls.map((call) => {
    const id = `${call.from}>${call.to}`;
    const cut = cuts.has(id);
    const down = cut ? CUT_REASON : (call.down ?? null);
    return {
      id,
      from: call.from,
      to: call.to,
      calls: down ? null : call.callsPerMinute,
      usual: call.callsPerMinute,
      delay: down ? null : delayOf(call),
      down,
      cut,
    };
  });
}

export const FAST_BELOW = 50;
export const SLOW_ABOVE = 150;

export type Band = 'fast' | 'middle' | 'slow' | 'quiet' | 'down';

export function bandOf({ delay, down }: Pick<TopoLink, 'delay' | 'down'>): Band {
  if (down) return 'down';
  if (delay === null) return 'quiet';
  if (delay < FAST_BELOW) return 'fast';
  return delay > SLOW_ABOVE ? 'slow' : 'middle';
}

export const BAND_SIGNAL: Record<Band, Signal> = {
  fast: { tone: 'ok', word: 'fast' },
  middle: { tone: 'ok', word: 'medium' },
  slow: { tone: 'wait', word: 'slow' },
  quiet: { tone: 'idle', word: 'no calls' },
  down: { tone: 'fail', word: 'dropped' },
};

const WIDEST = 10;
const MOST_CALLS = 64;

/** The square root keeps a quiet link visible beside a busy one. */
export function widthOf(calls: number, scale = 1): number {
  return calls <= 0 ? 1 : 1 + (WIDEST * scale - 1) * Math.sqrt(Math.min(calls, MOST_CALLS) / MOST_CALLS);
}

/** The work one agent waits for on another machine, as a link between the two agents. */
export interface HandOver extends LinkView {
  fromAgent: string;
  toAgent: string;
}

export function handOvers(
  links: readonly LinkView[],
  harnessOf: (taskId: string) => string | undefined,
): HandOver[] {
  return links.flatMap((link) => {
    const fromAgent = harnessIdOf(harnessOf(link.fromTask) ?? '');
    const toAgent = harnessIdOf(harnessOf(link.toTask) ?? '');
    return fromAgent && toAgent ? [{ ...link, fromAgent, toAgent }] : [];
  });
}

export interface Totals {
  /** Null when no link is known, or when nothing is known to pass and one of the links is down. */
  in: number | null;
  out: number | null;
  /** In and out together while every link is up. */
  usual: number;
  /** The slowest link that has a delay, or null when none has. */
  slowest: number | null;
  down: number;
}

/** What passes a set of nodes: one node, or a whole machine when traffic inside it does not count. */
export function totalsFor(links: readonly TopoLink[], inside: ReadonlySet<string>): Totals {
  const totals: Totals = { in: null, out: null, usual: 0, slowest: null, down: 0 };
  const passed = { in: 0, out: 0 };
  const sure = { in: false, out: false };
  const lost = { in: false, out: false };
  for (const link of links) {
    const from = inside.has(link.from);
    const to = inside.has(link.to);
    if (from === to) continue;
    totals.usual += link.usual;
    const way = from ? 'out' : 'in';
    if (link.calls === null) lost[way] = true;
    else {
      sure[way] = true;
      passed[way] += link.calls;
    }
    if (link.down) totals.down += 1;
    if (link.delay !== null) totals.slowest = Math.max(totals.slowest ?? 0, link.delay);
  }
  for (const way of ['in', 'out'] as const) totals[way] = passed[way] || (sure[way] && !lost[way] ? 0 : null);
  return totals;
}

/** In and out together. Null when no link is known, or when nothing is known to pass and a link is down. */
export function passing({ in: into, out, down }: Totals): number | null {
  const nothing = down > 0 || (into === null && out === null);
  return (into ?? 0) + (out ?? 0) || (nothing ? null : 0);
}

function reach(from: string, links: readonly TopoLink[]): Set<string> {
  const seen = new Set<string>();
  const next = [from];
  while (next.length) {
    const at = next.pop()!;
    for (const link of links) {
      if (link.from !== at || link.down || seen.has(link.to)) continue;
      seen.add(link.to);
      next.push(link.to);
    }
  }
  seen.delete(from);
  return seen;
}

/** Who can no longer get to what without this link. Asked of a link that is down, it answers for its repair. */
export function lostWithout(linkId: string, links: readonly TopoLink[]): Array<{ id: string; lost: string[] }> {
  const up = links.map((link) => (link.id === linkId ? { ...link, down: null } : link));
  const without = links.filter((link) => link.id !== linkId);
  return [...new Set(links.map((link) => link.from))].flatMap((id) => {
    const left = reach(id, without);
    const lost = [...reach(id, up)].filter((target) => !left.has(target));
    return lost.length ? [{ id, lost }] : [];
  });
}

/** Down first, then the slowest, then the busiest. */
export function byTrouble(a: TopoLink, b: TopoLink): number {
  return (
    Number(b.down !== null) - Number(a.down !== null) ||
    (b.delay ?? -1) - (a.delay ?? -1) ||
    (b.calls ?? -1) - (a.calls ?? -1)
  );
}

/** White-hot is for a task that runs now. A finished or queued agent keeps the kit's tone. */
export function agentTone(agent: AgentView): DeckTone {
  return agent.state === 'ok' && agent.task?.status === 'in-progress' ? 'run' : agent.state;
}
