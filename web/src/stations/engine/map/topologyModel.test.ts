import { describe, expect, it } from 'vitest';
import { buildAgents } from './mapModel';
import {
  bandOf,
  buildCalls,
  buildNodes,
  byTrouble,
  lostWithout,
  passing,
  totalsFor,
  widthOf,
} from './topologyModel';
import { SAMPLE_CALLS, sampleHistory } from './topologySample';

const agents = buildAgents();
const nodes = buildNodes(agents);
const ids = nodes.map((node) => node.id);
const none = new Set<string>();

describe('topology model', () => {
  it('has every agent, service, container and tool once, on its machine', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(nodes.filter((node) => node.kind === 'agent')).toHaveLength(8);
    expect(nodes.filter((node) => node.kind === 'service' && node.place === 'Mac').map((node) => node.name)).toEqual([
      'Model server',
      'Knowledge API',
      'Gateway',
    ]);
    expect(nodes.filter((node) => node.kind === 'container').map((node) => `${node.name} ${node.place}`)).toEqual([
      'veta-engine Rig',
      'postgres Rig',
    ]);
  });

  it('puts every tool an agent has in a group on that agent’s machine', () => {
    for (const agent of agents) {
      const held = nodes.filter((node) => node.kind === 'tool' && node.place === agent.place).flatMap((node) => node.parts ?? []);
      for (const tool of agent.tools.split(' · ')) expect(held).toContain(tool);
    }
  });

  it('links only things that exist, each pair once, and leaves nothing without a link', () => {
    const links = buildCalls(none);
    for (const link of links) {
      expect(ids).toContain(link.from);
      expect(ids).toContain(link.to);
    }
    expect(new Set(links.map((link) => link.id)).size).toBe(SAMPLE_CALLS.length);
    expect(ids.filter((id) => !links.some((link) => link.from === id || link.to === id))).toEqual([]);
  });

  it('takes an agent’s delay from its own record, and has none for a link that is down', () => {
    const links = buildCalls(none);
    const find = (id: string) => links.find((link) => link.id === id)!;
    expect(find('claude>gateway').delay).toBe(14);
    expect(find('hermes>broker').delay).toBe(103);
    expect(find('opencode>model-server')).toMatchObject({ delay: null, calls: null, down: 'OpenCode is signed out' });
  });

  it('names a delay by its band', () => {
    expect(bandOf({ delay: 49, down: null })).toBe('fast');
    expect(bandOf({ delay: 50, down: null })).toBe('middle');
    expect(bandOf({ delay: 150, down: null })).toBe('middle');
    expect(bandOf({ delay: 151, down: null })).toBe('slow');
    expect(bandOf({ delay: null, down: null })).toBe('quiet');
    expect(bandOf({ delay: 10, down: 'gone' })).toBe('down');
  });

  it('draws more traffic wider', () => {
    expect(widthOf(0)).toBe(1);
    expect(widthOf(4)).toBeLessThan(widthOf(16));
    expect(widthOf(64)).toBe(widthOf(900));
  });

  it('counts only what crosses the edge of a machine', () => {
    const rig = new Set(nodes.filter((node) => node.place === 'Rig').map((node) => node.id));
    expect(totalsFor(buildCalls(none), rig)).toEqual({ in: 44, out: 45, usual: 89, slowest: 212, down: 1 });
  });

  it('cuts a link without a made-up number, and says who loses what', () => {
    const id = 'gateway>anthropic-api';
    const before = lostWithout(id, buildCalls(none));
    const links = buildCalls(new Set([id]));
    expect(links.find((link) => link.id === id)).toMatchObject({ calls: null, usual: 46, delay: null, cut: true });
    expect(before).toEqual([
      { id: 'claude', lost: ['anthropic-api'] },
      { id: 'antigravity', lost: ['anthropic-api'] },
      { id: 'gateway', lost: ['anthropic-api'] },
    ]);
    expect(lostWithout(id, links)).toEqual(before);
    expect([...links].sort(byTrouble)[0]!.down).not.toBeNull();
  });

  it('ends its history in the value of now', () => {
    expect(sampleHistory('a>b', 40, 0).at(-1)).toBe(0);
    expect(sampleHistory('a>b', 40, 0)[0]).toBeGreaterThan(20);
    expect(sampleHistory('a>b', 40, null).at(-1)).toBeNull();
    const steady = sampleHistory('a>b', 40, 40);
    expect(steady).toHaveLength(30);
    expect(steady).toEqual(sampleHistory('a>b', 40, 40));
    expect(steady).not.toEqual(sampleHistory('b>a', 40, 40));
  });

  it('gives no 0 for traffic it cannot know', () => {
    const at = (id: string, cuts: ReadonlySet<string> = none) => totalsFor(buildCalls(cuts), new Set([id]));
    // Two links without calls and one that is down: what passes is not known.
    expect(at('opencode')).toMatchObject({ out: null, down: 1 });
    expect(passing(at('opencode'))).toBeNull();
    expect(passing(at('rig-local-model'))).toBe(0);
    expect(passing(totalsFor([], new Set(['claude'])))).toBeNull();
    const cut = at('gateway', new Set(['gateway>anthropic-api']));
    expect(cut).toMatchObject({ in: 70, out: 45, down: 1 });
    expect(passing(cut)).toBe(115);
  });
});
