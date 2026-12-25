import { describe, expect, it, vi } from 'vitest';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import {
  buildAgents,
  buildLinks,
  budgetText,
  firstAgentForPlace,
  openTaskForPlace,
  summarizePlace,
  tasksOnPlace,
  taskStateText,
  taskTone,
} from './mapModel';

const tasks = DEMO_SNAPSHOT.tasks;

describe('map model', () => {
  it('puts each harness on the machine the Overview sample gives it', () => {
    const agents = buildAgents(tasks);
    expect(agents).toHaveLength(8);
    expect(agents.find((agent) => agent.id === 'claude')?.place).toBe('Mac');
    expect(agents.find((agent) => agent.id === 'codex')?.place).toBe('Rig');
    expect(agents.find((agent) => agent.id === 'perplexity')?.place).toBe('Cloud');
  });

  it('gives each agent one current task, its state and its budget used', () => {
    const agents = buildAgents(tasks);
    const claude = agents.find((agent) => agent.id === 'claude')!;
    expect(claude.task?.task_id).toBe('demo-t06');
    expect(claude.stateLabel).toBe('Needs you');
    expect(claude.state).toBe('wait');
    expect(claude.budgetPct).toBeCloseTo(74, 0);

    const codex = agents.find((agent) => agent.id === 'codex')!;
    expect(codex.task?.task_id).toBe('demo-s03');
    expect(codex.stateLabel).toBe('Queued');

    const opencode = agents.find((agent) => agent.id === 'opencode')!;
    expect(opencode.stateLabel).toBe('Signed out');
    // Only the owner can sign in, so it waits for the owner and is not a failure.
    expect(opencode.state).toBe('wait');

    const perplexity = agents.find((agent) => agent.id === 'perplexity')!;
    expect(perplexity.task).toBeNull();
    expect(perplexity.stateLabel).toBe('Idle');
    expect(perplexity.budgetPct).toBeCloseTo(64, 0);
    expect(perplexity.used).toBe(64);
  });

  it('draws a line only when an open task waits on a task running on another place', () => {
    const links = buildLinks(tasks);
    expect(links.map((link) => `${link.from}-${link.to}`)).toEqual(['Mac-Rig']);
    expect(links[0]!.label).toContain('Engineer: worker core on Mac');
    expect(links[0]!.label).toContain('Verifier: independent check on Rig');
  });

  it('sums the budget of the agents that report it and says how many do not', () => {
    const mac = buildAgents(tasks).filter((agent) => agent.place === 'Mac');
    const summary = summarizePlace(mac);
    expect(summary.usedTotal).toBe(186);
    expect(summary.limitTotal).toBe(320);
    expect(summary.needs).toBe(2);
    expect(budgetText(summary)).toBe('186 of 320');
    const rig = summarizePlace(buildAgents(tasks).filter((agent) => agent.place === 'Rig'));
    expect(budgetText(rig)).toBe('370 of 510 · 1 not reported');
  });

  it('lists every sample task under the machine its harness runs on', () => {
    const agents = buildAgents(tasks);
    expect(tasksOnPlace(tasks, agents, 'Mac').map((task) => task.task_id)).toEqual([
      'demo-t01',
      'demo-t06',
      'demo-t07',
      'demo-s00',
      'demo-s01',
      'demo-i01',
    ]);
    expect(tasksOnPlace(tasks, agents, 'Rig')).toHaveLength(8);
    expect(tasksOnPlace(tasks, agents, 'Cloud')).toEqual([]);
    expect(taskTone(tasks.find((task) => task.task_id === 'demo-t06')!)).toBe('wait');
    // Blocked waits on other work. It did not fail, so it is not red.
    expect(taskTone(tasks.find((task) => task.task_id === 'demo-t08')!)).toBe('idle');
    expect(agents.find((agent) => agent.id === 'deepseek')).toMatchObject({ state: 'idle', stateLabel: 'Blocked' });
    expect(agents.filter((agent) => agent.state === 'fail')).toEqual([]);
  });

  it('has no queue for a harness without a record, and does not call it 0', async () => {
    vi.resetModules();
    vi.doMock('../../../data/engineProvenance', () => ({ HARNESS_PROVENANCE: [] }));
    try {
      const fresh = await import('./mapModel');
      expect(fresh.buildAgents(tasks).map((agent) => agent.queue)).toEqual(Array(8).fill(null));
    } finally {
      vi.doUnmock('../../../data/engineProvenance');
      vi.resetModules();
    }
  });

  it('reads each harness sample context, queue, tools and trace', () => {
    const agents = buildAgents(tasks);
    const claude = agents.find((agent) => agent.id === 'claude')!;
    expect(claude.contextPct).toBe(42);
    expect(claude.queue).toBe(2);
    expect(claude.tools).toContain('read_file');
    expect(claude.trace).toHaveLength(3);
    const deepseek = agents.find((agent) => agent.id === 'deepseek')!;
    expect(deepseek.contextPct).toBe(64);
    expect(deepseek.queue).toBe(1);
    expect(deepseek.trace.at(-1)).toContain('Gate BLOCKED');
  });

  it('picks the running task and the waiting agent a place hands to the other tabs', () => {
    const agents = buildAgents(tasks);
    expect(openTaskForPlace(tasks, agents, 'Mac')?.task_id).toBe('demo-t06');
    expect(openTaskForPlace(tasks, agents, 'Rig')?.task_id).toBe('demo-s02');
    expect(openTaskForPlace(tasks, agents, 'Cloud')).toBeNull();
    expect(firstAgentForPlace(agents, 'Mac')?.id).toBe('claude');
    expect(taskStateText(tasks.find((task) => task.task_id === 'demo-t06')!)).toBe(
      'In progress · Awaiting approval',
    );
  });
});
