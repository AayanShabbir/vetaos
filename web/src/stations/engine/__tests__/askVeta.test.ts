import { describe, expect, it } from 'vitest';
import { PLAN_SAMPLE } from '../../../data/enginePlan';
import { GITHUB_SAMPLE } from '../github/githubSample';
import { askAnswer, type AskData } from '../overview/askVeta';

const data: AskData = {
  alerts: [
    {
      title: 'Plan step 2 awaits approval',
      state: 'Needs approval',
      reason: 'Human approval is required before dispatch.',
      actionLabel: 'Open Plan',
    },
    {
      title: 'History read failed',
      state: 'Error',
      reason: 'Nothing was cached.',
      actionLabel: 'Open System',
    },
  ],
  plan: PLAN_SAMPLE,
  running: [
    { title: 'Engineer: worker core', harness: 'Claude', elapsed: '14m 20s', budget: '30m' },
    { title: 'Boost night-side city lights falloff', harness: 'Hermes', elapsed: '7m 44s', budget: '20m' },
  ],
  pulls: GITHUB_SAMPLE.pulls,
};

describe('Ask Veta answers', () => {
  it('answers each preset from on-screen data and names its source', () => {
    const needs = askAnswer('needs', data);
    expect(needs.answer).toContain('Plan step 2 awaits approval');
    expect(needs.source).toBe('Needs you · ranked alerts');

    const ready = askAnswer('ready', data);
    expect(ready.answer).toContain('P-05');
    expect(ready.answer).toContain('P-03 complete');
    expect(ready.answer).toContain('0/2');
    expect(ready.source).toContain('Plan tasks');

    const budget = askAnswer('budget', data);
    expect(budget.answer).toContain('Engineer: worker core');
    expect(budget.answer).toContain('48%');
    expect(budget.source).toContain('Running');

    const checks = askAnswer('checks', data);
    expect(checks.answer).toContain('#42');
    expect(checks.answer).toContain('lint');
    expect(checks.source).toContain('GitHub');
  });

  it('gives no budget where the runs on screen have none, and says why', () => {
    const budget = askAnswer('budget', { ...data, running: null, noBudget: '1 run is alive, and the ledger gives no budget for them.' });
    expect(budget.answer).toBe('Not known. 1 run is alive, and the ledger gives no budget for them.');
    expect(budget.source).toBe('Running · engine ledger');
  });

  it('names the tool when the filter leaves nothing', () => {
    const nothing = { ...data, alerts: [], running: [], only: 'Codex' };
    expect(askAnswer('needs', nothing).answer).toBe('Nothing about Codex needs you.');
    expect(askAnswer('budget', nothing).answer).toBe('No Codex task is running.');
  });
});
