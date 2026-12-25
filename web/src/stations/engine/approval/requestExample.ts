import type { DesktopRequestBridge } from '../../../requests/requestAdapter';
import type { RequestDetail, RequestRun, RequestUsage, RunUsage } from '../../../requests/requestContract';

// Shown in a browser, where there is no desktop bridge. Actions always answer `unavailable`.
const NO_USAGE: RunUsage = { tokens_in: null, tokens_out: null, tokens_cached: null, cost_usd: null, cost_source: null };

const run = (run_id: string, harness: string, kind: string, state: string, parent: string | null = null): RequestRun => ({
  run_id,
  parent_run_id: parent,
  harness,
  kind,
  state,
  retry_of: null,
  usage: NO_USAGE,
});

const usage = (runs: number): RequestUsage => ({
  tokens_in: { known: null, unknown_runs: runs },
  tokens_out: { known: null, unknown_runs: runs },
  tokens_cached: { known: null, unknown_runs: runs },
  cost_usd: { known: null, unknown_runs: runs },
  cost_sources: [],
});

const detail = (
  over: Pick<RequestDetail, 'request_id' | 'state' | 'checked' | 'kind' | 'goal' | 'runs'>,
): RequestDetail => ({
  reason: null,
  repo: 'vetaos',
  base_sha: '0'.repeat(40),
  lead_harness: 'claude',
  harnesses: ['claude', 'codex'],
  paths: ['engine/'],
  runs_used: over.runs.length,
  max_runs: 4,
  max_minutes: 60,
  repair_rounds: 0,
  patch_sha256: null,
  digest: 'a'.repeat(64),
  usage: usage(over.runs.length),
  ...over,
});

export const EXAMPLE_REQUESTS: readonly RequestDetail[] = [
  detail({
    request_id: 'example-1',
    state: 'draft',
    checked: false,
    kind: 'change',
    goal: 'Show the age of the last ledger read in the status bar',
    runs: [],
  }),
  detail({
    request_id: 'example-2',
    state: 'active',
    checked: false,
    kind: 'change',
    goal: 'Keep one run from overwriting another run’s sign-in',
    runs: [run('run-lead', 'claude', 'lead', 'running'), run('run-review', 'codex', 'review', 'queued', 'run-lead')],
  }),
  detail({
    request_id: 'example-3',
    state: 'done',
    checked: true,
    kind: 'report',
    goal: 'Compare two ways to back up the Engine database',
    runs: [run('run-report', 'claude', 'lead', 'succeeded')],
  }),
];

const live = <T extends object>(body: T) => ({ state: 'live', fetched_at: new Date().toISOString(), ...body });
const refused = async () => ({ state: 'unavailable' });

export const exampleRequestBridge: DesktopRequestBridge = {
  list: async () =>
    live({
      next: null,
      requests: EXAMPLE_REQUESTS.map((request) => {
        const { request_id, state, reason, checked, kind, goal, repo, lead_harness, harnesses, runs_used, max_runs } =
          request;
        return {
          ...{ request_id, state, reason, checked, kind, goal, repo, lead_harness, harnesses, runs_used, max_runs },
          created_at: '2026-12-23T10:00:00Z',
          deadline_at: null,
          run_states: request.runs.map((item) => item.state).filter((s) => s === 'queued' || s === 'running'),
        };
      }),
    }),
  read: async (requestId) => live({ request: EXAMPLE_REQUESTS.find((r) => r.request_id === requestId) }),
  result: async (requestId) => {
    const request = EXAMPLE_REQUESTS.find((r) => r.request_id === requestId)!;
    return live({
      result: {
        request_id: requestId,
        kind: request.kind,
        state: 'done',
        reason: null,
        checked: true,
        run_id: request.runs[0]?.run_id ?? null,
        harness: 'claude',
        run_kind: 'lead',
        code: null,
        report: JSON.stringify({
          claims: [
            { claim: 'Sample report: a nightly dump is simpler to run.', source: 'Example source 1' },
            { claim: 'Sample report: a streaming replica loses less data.', source: 'Example source 2' },
          ],
        }),
        patch: null,
        patch_sha256: null,
        runs: request.runs,
        usage: request.usage,
      },
    });
  },
  watch: async () => live({ events: [], after: null, ended: true }),
  create: refused,
  approve: refused,
  stopBranch: refused,
  stopRequest: refused,
  stopAll: refused,
  tools: refused,
  usage: refused,
};
