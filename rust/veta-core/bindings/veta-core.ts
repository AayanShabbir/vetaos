// Made from rust/veta-core/src/wire.rs and the crates it serves by `cargo test`. Do not edit.
// `null` means unknown, never zero and never empty.

export type Topic = "runs" | "tools" | "machines" | "health" | "veta";

/**
 * Every failed request has this body.
 */
export type Problem = {
/**
 * Fixed, for programs.
 */
code: string,
/**
 * One sentence for people.
 */
say: string,
/**
 * `null`: trying again later is not known to help.
 */
retry_after_s: number | null, };

export type State = "live" | "stale" | "sample" | "unknown";

export type SourceState = { state: State,
/**
 * When the data was last read in full.
 */
as_of: string | null, reason?: string, };

export type LastAnswer = { at: string,
/**
 * `null` for a source that is not asked over HTTP.
 */
http_status: number | null, took_ms: number, };

export type SourceHealth = { source: string,
/**
 * The last time it answered at all, also with an error.
 */
last_answer: LastAnswer | null, state: State,
/**
 * When the data was last read in full.
 */
as_of: string | null, reason?: string, };

export type Health = { v: number, at: string, sources: Array<SourceHealth>, };

export type RunState = "queued" | "running" | "stopping" | "succeeded" | "failed" | "cancelled" | "unknown";

/**
 * One of the newest 200 runs of the engine's ledger.
 */
export type Run = { run_id: string, command_id: string | null, state: RunState, started_at: string | null, ended_at: string | null, receipt_ref: string | null, };

/**
 * Same fields as `EngineTool` in the web app.
 */
export type Tool = { harness: string, enabled: boolean | null, version: string | null, queued: number | null, last_run_at: string | null, last_run_ok: boolean | null, last_error: string | null, };

/**
 * Facts that stay the same between two starts, so that the stream is quiet.
 */
export type Machine = { machine_id: string, host: string | null, os: string | null, os_version: string | null, cpu: string | null, ram_total_bytes: number | null, booted_at: string | null, };

export type ImportPhase = "checking" | "importing" | "done" | "failed";

/**
 * One import of a Health export. The newest 5 are kept until the gateway ends.
 */
export type Import = { import_id: string, phase: ImportPhase, replace: boolean, started_at: string, ended_at: string | null,
/**
 * Unpacked bytes of this phase. It starts again at 0 for `importing`.
 */
read_bytes: number,
/**
 * What the file says it holds. `null` before the first piece.
 */
of_bytes: number | null,
/**
 * What the check found.
 */
check: HealthReceipt | null,
/**
 * What was imported.
 */
receipt: HealthReceipt | null, problem: Problem | null, };

export type AskState = "working" | "waiting" | "done" | "failed" | "cancelled" | "declined";

/**
 * One question to Veta. The newest 20 are kept until the gateway ends, without their text.
 */
export type Ask = { ask_id: string, state: AskState, asked_at: string, ended_at: string | null,
/**
 * The engine's request for the report, once there is one.
 */
request_id: string | null,
/**
 * More than the delta `error` says, when there is more to say.
 */
problem: Problem | null, };

/**
 * The topic says which one it is.
 */
export type Item = Run | Tool | Machine | Import | Ask;

/**
 * The client's first and only message, within 5 seconds: the last `seq` it has of each topic.
 * Without one, the topic starts with a `resync`.
 */
export type Hello = { last: { [topic in Topic]?: number | null }, };

export type ResyncWhy = "first" | "gone" | "slow";

export type Body = { "op": "put", id: string, item: Item, } | { "op": "remove", id: string, } | { "op": "state" } & SourceState | { "op": "event", run_id: string,
/**
 * The engine's own count within the run.
 */
run_seq: number,
/**
 * For example `claimed` or `finished`.
 */
kind: string, state: RunState, at: string, } | { "op": "delta", ask_id: string, delta: VetaDelta, } | { "op": "offer", ask_id: string, prepared: Prepared, } | { "op": "resync", why: ResyncWhy, };

/**
 * `seq` grows by exactly 1 within a topic, except at a `resync`, which has the newest `seq`.
 */
export type Frame = { v: number, topic: Topic, seq: number, at: string, source: string, body: Body, };

export type Snapshot = { v: number, topic: Topic, seq: number, at: string, source: string,
/**
 * In no order. `null`: not known. An empty list: known to be empty.
 */
items: Array<Item> | null, state: State,
/**
 * When the data was last read in full.
 */
as_of: string | null, reason?: string, };

export type RequestTarget = { request_id: string, };

export type BranchTarget = { request_id: string, run_id: string, };

/**
 * Every unfinished request of the workspace.
 */
export type EverythingTarget = Record<string, never>;

export type CommandApproval = { command_id: string, task_key: string, command: string, protocol_id: string, protocol_digest: string, };

export type CommandTarget = { command_id: string, };

export type Verdict = "succeeded" | "failed" | "not_applied";

export type Reconcile = { command_id: string, run_id: string, verdict: Verdict, evidence: string, };

/**
 * `POST /v1/actions/{name}/prepare`: each name and the body it takes.
 */
export type ActionInputs = { approve_request: RequestTarget, stop_request: RequestTarget, stop_branch: BranchTarget, stop_all: EverythingTarget, approve_command: CommandApproval, cancel_command: CommandTarget, reconcile_command: Reconcile, };

/**
 * The answer of `prepare`. Nothing has happened yet.
 */
export type Prepared = { confirm_id: string, expires_at: string, name: string,
/**
 * One sentence for people.
 */
will: string,
/**
 * What it will happen to, as the engine describes it now.
 */
target: Record<string, unknown>, };

/**
 * The answer of `confirm`, only when the engine said that it is done.
 */
export type Done = { confirm_id: string, name: string, at: string,
/**
 * The engine's own answer.
 */
result: unknown, };

export type AuditEvent = "prepared" | "confirmed" | "done" | "refused" | "unknown";

export type AuditEntry = { at: string, event: AuditEvent, name: string,
/**
 * The first 8 digits of the `confirm_id`: enough to join lines, too few to confirm with.
 */
confirm_ref: string, target_id: string | null, code: string | null, };

export type AuditList = {
/**
 * The newest 500, oldest first.
 */
entries: Array<AuditEntry>,
/**
 * Lines that could not be read, for example cut off by a crash.
 */
unreadable: number, };

export type HealthRange = { from: string, to: string, };

export type HealthSource = {
/**
 * "live", "stale" or "unknown". "sample" is for screens with made-up data and never comes from here.
 */
state: string, as_of: string | null, reason?: string, };

export type HealthPoint = { day: string, value: number, };

export type HealthBaseline = { median: number, low: number, high: number, days: number, };

export type HealthSignal = { id: string, unit: string, latest: HealthPoint | null, baseline: HealthBaseline | null, state: string,
/**
 * Change over 28 days, in the unit of the signal.
 */
trend_28d: number | null, series: Array<HealthPoint>, why: string, };

export type ReadinessPart = { id: string, points: number, max: number, why: string, };

export type Readiness = { score: number | null, parts: Array<ReadinessPart>, missing: Array<string>, };

export type HealthWorkout = { day: string, kind: string, minutes: number, kcal: number | null, avg_hr: number | null, };

export type HealthNote = { level: string, say: string, signals: Array<string>, };

export type HealthSummary = { version: number, generated_at: string, range: HealthRange, source: HealthSource, signals: Array<HealthSignal>, readiness: Readiness, workouts: Array<HealthWorkout>, notes: Array<HealthNote>, };

/**
 * What was left out. One number for all unused types on purpose: which types a person has is private too.
 */
export type HealthSkipped = {
/**
 * Elements that this program does not use.
 */
not_used: number,
/**
 * Wanted, but with an unknown unit, date or value.
 */
unreadable: number,
/**
 * Wanted, but outside of what is possible.
 */
implausible: number, };

/**
 * What one run read. Counts only, never a value.
 */
export type HealthReceipt = {
/**
 * False for a dry run.
 */
imported: boolean,
/**
 * Usable records per signal.
 */
read: { [key in string]: number }, workouts: number,
/**
 * Records that were not in the database yet; null for a dry run.
 */
added: number | null, skipped: HealthSkipped, from: string | null, to: string | null, };

/**
 * `POST /v1/health/import`. The answer is 202; the rest comes on the topic `health`.
 */
export type ImportInput = {
/**
 * The full path of `export.zip` or `export.xml` on the machine of the gateway.
 */
path: string,
/**
 * The database holds exactly this export afterwards.
 */
replace?: boolean, };

export type ImportStarted = { import_id: string, };

/**
 * What a person logs. `null` means not known.
 */
export type WorkoutSetInput = {
/**
 * An id such as `back_squat`: small letters, digits and `_`.
 */
exercise: string, weight_g: number | null, reps: number,
/**
 * 1 to 10.
 */
effort: number | null,
/**
 * RFC 3339 with its offset, kept as it was written.
 */
time: string, };

export type WorkoutSet = { id: number,
/**
 * An id such as `back_squat`: small letters, digits and `_`.
 */
exercise: string, weight_g: number | null, reps: number,
/**
 * 1 to 10.
 */
effort: number | null,
/**
 * RFC 3339 with its offset, kept as it was written.
 */
time: string, };

/**
 * The newest sets first.
 */
export type WorkoutSetPage = { sets: Array<WorkoutSet>,
/**
 * All sets in the log, not only these.
 */
total: number,
/**
 * The `before` of the next page. `null`: this was the last one.
 */
next: number | null, };

export type FitRegion = "neck" | "traps_upper" | "traps_mid" | "rhomboids" | "delt_front" | "delt_side" | "delt_rear" | "chest_upper" | "chest_lower" | "biceps" | "triceps" | "forearms" | "lats" | "erector_lower" | "abs_upper" | "abs_lower" | "obliques" | "glute_max" | "glute_med" | "quads" | "hamstrings" | "adductors" | "calves" | "tibialis";

/**
 * Why a value is null.
 */
export type FitReason = "short_history" | "no_body_weight" | "no_weight" | "unknown_exercise";

/**
 * One region, or all of them together. Loads are in kilogram x reps.
 */
export type FitReading = { load_7d: number | null,
/**
 * The mean week of the last 28 days, or of the whole log if that is shorter.
 */
load_28d_weekly: number | null,
/**
 * 0.5: a usual week. 1: twice the usual or more.
 */
strain: number | null,
/**
 * 1: nothing left to feel.
 */
recovery: number | null,
/**
 * `recovery` counts a set without an effort, taken as the hardest: it may be too low.
 */
effort_missing: boolean, last_trained: string | null,
/**
 * Set when a value above is null. `last_trained` can also be null: then it never was.
 */
reason: FitReason | null, };

export type FitDay = { at: string,
/**
 * All regions are there.
 */
regions: Record<FitRegion, FitReading>, overall: FitReading,
/**
 * Ids from the last 28 days that are in no table. If there are any, a region can have more load than shown.
 */
unknown_exercises: Array<string>, };

/**
 * `GET /v1/fit/body?at=`, by default now.
 */
export type FitBody = { v: number, day: FitDay,
/**
 * How many sets are in the log.
 */
sets: number,
/**
 * How many body weights came from the Health export. `null`: there is no export or it cannot be read, see
 * `problem`. 0: the export has none.
 */
weigh_ins: number | null,
/**
 * When the newest weight that counts at `at` was taken. It can be long ago.
 */
newest_weigh_in: string | null,
/**
 * How old the Health export is. `null`: it cannot be read, see `problem`.
 */
weigh_ins_from: SourceState | null,
/**
 * Why the body weights are missing. The rest of the answer is still good.
 */
problem: Problem | null, };

export type GithubState = "live" | "stale" | "sample" | "unknown";

/**
 * How sure the reader is of one part.
 */
export type GithubSource = { state: GithubState,
/**
 * When GitHub last confirmed the oldest piece that was used.
 */
as_of: string | null, reason?: string, };

export type RepoSource = { repo: GithubRepo, source: GithubSource,
/**
 * True when GitHub has more than was read; null when that is not known.
 */
truncated: boolean | null, };

/**
 * `owner/name`, checked once.
 */
export type GithubRepo = string;

/**
 * Text to show: one line, no control, bidi or invisible characters, at most 300 characters.
 */
export type GithubText = string;

/**
 * A commit id: 40 or 64 hex digits, so it can go into a path as it is.
 */
export type GithubSha = string;

/**
 * The words the screens already use, and `none` for "there are no checks".
 */
export type CheckState = "none" | "skipped" | "pass" | "running" | "fail";

export type PullCheck = { name: GithubText, state: CheckState | null, };

export type PullReview = "approved" | "changes" | "none";

export type PullState = "open" | "draft" | "merged" | "closed";

export type Pull = { repo: GithubRepo, number: number, title: GithubText, author: GithubText | null, branch: GithubText, base: GithubText, head_sha: GithubSha, state: PullState,
/**
 * The last word of each owner, member or collaborator. Null when not read.
 */
review: PullReview | null,
/**
 * Null when not read, and while GitHub is still working it out.
 */
conflicts: boolean | null,
/**
 * What could be read. Null when nothing was.
 */
checks: Array<PullCheck> | null,
/**
 * The worst of all checks. Null when some are unknown and none is known to fail.
 */
checks_state: CheckState | null, created_at: string | null, updated_at: string | null, age_days: number | null, };

export type GithubPulls = { source: GithubSource, repos: Array<RepoSource>,
/**
 * Open and draft ones. Null when a repository is unknown or was not read to the end.
 */
open: number | null, items: Array<Pull> | null, };

export type Issue = { repo: GithubRepo, number: number, title: GithubText, author: GithubText | null, labels: Array<GithubText>, created_at: string | null, updated_at: string | null, age_days: number | null, idle_days: number | null,
/**
 * No news for `stale_after_days`, or somebody labelled it `stale`.
 */
stale: boolean | null, };

export type GithubIssues = { source: GithubSource, repos: Array<RepoSource>, open: number | null, stale_after_days: number, items: Array<Issue> | null, };

export type ActionsColumn = { sha: GithubSha, branch: GithubText | null, created_at: string | null, };

export type ActionsCell = { run_id: number, attempt: number, state: CheckState | null,
/**
 * Of the last attempt. Null while it runs.
 */
seconds: number | null, };

export type ActionsRow = { workflow: GithubText,
/**
 * A push and a pull request test different code for the same commit, so each has its own row.
 */
event: GithubText,
/**
 * One for each column. Null: no run was seen.
 */
cells: Array<ActionsCell | null>, };

/**
 * Workflows down, commits across. Built from the newest runs only.
 */
export type ActionsMatrix = { repo: GithubRepo,
/**
 * Newest first.
 */
columns: Array<ActionsColumn>, rows: Array<ActionsRow>,
/**
 * How many runs GitHub listed, how many of them are finished, and of how many of those the jobs
 * are known. The rest is read by the next decks; until then the two job lists miss it.
 */
runs_read: number, runs_finished: number, runs_with_jobs: number, };

export type SlowJob = { repo: GithubRepo, workflow: GithubText, job: GithubText, median_seconds: number, max_seconds: number,
/**
 * How many finished jobs these numbers come from, and the run with the slowest.
 */
samples: number, slowest_run_id: number, };

export type FailedTest = {
/**
 * Null when the name comes from the log.
 */
path: GithubText | null, line: number | null, text: GithubText, };

/**
 * A job that failed and later passed on the same commit.
 */
export type FlakyTest = { repo: GithubRepo, workflow: GithubText, job: GithubText, sha: GithubSha, failures: number, failed_run_id: number, passed_run_id: number, failed_at: string, passed_at: string, failed_steps: Array<GithubText>,
/**
 * From what the test tool reported to GitHub, or else from the log of the job. Null when neither
 * could be read, empty when they name no test.
 */
failed_tests: Array<FailedTest> | null, };

export type GithubActions = { source: GithubSource, repos: Array<RepoSource>,
/**
 * One for each repository that could be read.
 */
matrix: Array<ActionsMatrix> | null, slowest_jobs: Array<SlowJob> | null, flaky_tests: Array<FlakyTest> | null, };

export type AuthorKind = "person" | "agent";

/**
 * Commits of one UTC day. Null, never 0, where the history was not read.
 */
export type CommitDay = { date: string, total: number | null, person: number | null, agent: number | null, };

/**
 * A year of the default branch of one repository. The sums are null when a day is.
 */
export type CommitYear = { repo: GithubRepo, total: number | null, person: number | null, agent: number | null,
/**
 * Oldest first, one entry for each day.
 */
days: Array<CommitDay>, };

export type GithubCommits = { source: GithubSource, repos: Array<RepoSource>, time_zone: string,
/**
 * All repositories together. Null in a day that one of them does not know.
 */
days: Array<CommitDay> | null,
/**
 * One year for each repository that could be read.
 */
by_repo: Array<CommitYear> | null, };

export type GithubRelease = { tag: GithubText, published_at: string | null, };

export type GithubCommit = { sha: GithubSha, title: GithubText, author: GithubText | null, kind: AuthorKind, committed_at: string | null, };

/**
 * Commits on the default branch that the latest release does not have.
 */
export type Unreleased = { repo: GithubRepo, branch: GithubText,
/**
 * False when the repository has no full release: then every commit is unreleased.
 */
has_release: boolean, release: GithubRelease | null, count: number | null,
/**
 * The newest ones, newest first, at most 100.
 */
commits: Array<GithubCommit> | null, };

export type GithubReleases = { source: GithubSource, repos: Array<RepoSource>, items: Array<Unreleased> | null, };

export type GithubCacheNote = { on: boolean, reason?: string, };

/**
 * What GitHub last said about the calls of this hour.
 */
export type GithubRate = { source: GithubSource, limit: number | null, left: number | null, resets_at: string | null,
/**
 * GitHub asked for no calls before this time.
 */
blocked_until: string | null,
/**
 * Calls this deck made.
 */
calls_made: number, };

export type GithubDeck = { version: number, generated_at: string,
/**
 * `gh` or `public`.
 */
transport: string, cache: GithubCacheNote, rate: GithubRate, pulls: GithubPulls, issues: GithubIssues, actions: GithubActions, commits: GithubCommits, unreleased: GithubReleases, };

export type AutopsyCause = "time_limit" | "sign_in" | "quota" | "test_failed" | "tool_crash" | "stopped_by_owner" | "lost_machine" | "unknown";

/**
 * `proven`: the engine, the runner or an error code of the tool says it. `likely`: read from its words.
 */
export type AutopsyCertainty = "proven" | "likely";

/**
 * Points at an event. Its text stays out, because a run can print anything.
 */
export type AutopsyEvent = { seq: number, type: string, at: string, };

export type AutopsyLink = { event: AutopsyEvent,
/**
 * Our own words, never the text of the event.
 */
why: string,
/**
 * This event proves the cause. False: it only belongs to the end.
 */
proves: boolean, };

export type Autopsy = { run_id: string, harness: string, kind: string, state: RunState,
/**
 * `null`: the run did not break. It succeeded or has not ended.
 */
cause: AutopsyCause | null,
/**
 * Somebody or something stopped the run. The cause says who, when that is known.
 */
stopped: boolean,
/**
 * `null` when the cause is unknown or null.
 */
certainty: AutopsyCertainty | null,
/**
 * The code of the engine or the runner, when it gave one.
 */
code: string | null, exit_code: number | null,
/**
 * The earliest event of the chain.
 */
first_bad: AutopsyEvent | null,
/**
 * From the end back to the first bad event.
 */
chain: Array<AutopsyLink>, last_good: AutopsyEvent | null,
/**
 * Hash of the wording of the failure.
 */
shape: string | null, };

/**
 * `GET /v1/runs/{id}/autopsy`. No text that a run printed is in it.
 */
export type RunAutopsy = { v: number, at: string, request_id: string,
/**
 * False: the request still works, so there can be more events.
 */
complete: boolean, autopsy: Autopsy,
/**
 * The same for two runs that broke in the same way. `null` when the run did not break.
 */
fingerprint: string | null, };

export type UsageUnit = "tokens" | "cost_usd" | "runs";

/**
 * An 80 % range, in the unit of the answer.
 */
export type ForecastBurn = { low: number, likely: number, high: number, };

/**
 * `will_run_out`: the whole range is before the reset. `may_run_out`: a part of it is.
 */
export type ForecastOutlook = "already_out" | "will_run_out" | "may_run_out" | "will_not" | "unknown";

export type ForecastRunsOut = { earliest: string,
/**
 * `null`: the slow end of the range does not reach the limit before the reset, or at all.
 */
latest: string | null, };

export type ForecastSure = "low" | "medium" | "high";

export type Forecast = {
/**
 * The last sample. The forecast knows no other "now".
 */
as_of: string, used: number, burn_per_hour: ForecastBurn, outlook: ForecastOutlook, runs_out: ForecastRunsOut | null, sure: ForecastSure, samples: number, span_minutes: number, };

/**
 * `GET /v1/tools/{id}/forecast`, from the engine's use by day.
 */
export type ToolForecast = { v: number, at: string, tool: string, unit: UsageUnit,
/**
 * From the config of the gateway. `null`: none is set, so only the pace is told.
 */
limit: number | null, resets_at: string | null,
/**
 * Runs since the last reset that did not say what they used, or have not ended. With any there is no forecast.
 */
unknown_runs: number,
/**
 * The part of the use since the last reset that is known. `null`: none is. It is never the whole while there
 * is a `problem`, unless that is `too_few_days`.
 */
used_at_least: number | null,
/**
 * `null`: nobody can say, see `problem`.
 */
forecast: Forecast | null,
/**
 * Why there is no forecast: `usage_unknown`, `reset_mid_day`, `history_too_short` or `too_few_days`.
 */
problem: Problem | null, };

export type RunBroke = { run_id: string, cause: AutopsyCause, certainty: AutopsyCertainty | null, code: string | null, };

export type RunWaits = { run_id: string, state: RunState | null, };

export type NeedsOwner = { request_id: string, reason: string | null, };

export type RunsSince = { finished: Array<string>, broke: Array<RunBroke>,
/**
 * Stopped runs neither finished nor broke. Only an autopsy can say who stopped them.
 */
stopped: Array<string>,
/**
 * Runs without an end, also when they have no new event.
 */
waits: Array<RunWaits>,
/**
 * `null`: the list of requests could not be read.
 */
needs_owner: Array<NeedsOwner> | null,
/**
 * Finished, broke, waits, and how much is new, each as one line.
 */
facts: [string, string, string, string], };

/**
 * `GET /v1/since?topic=&seq=`: what the frames after `seq` changed.
 */
export type SinceAnswer = { v: number, at: string, topic: Topic,
/**
 * Ask with this one next time.
 */
seq: number,
/**
 * False: older frames are gone or from an earlier start, so this is only the end of it.
 */
complete: boolean,
/**
 * The ids that a `put` named, each once.
 */
changed: Array<string>, removed: Array<string>,
/**
 * Only for `runs`: what finished, broke and waits, from the events of requests.
 */
runs: RunsSince | null, };

export type VetaModule = "life" | "school" | "fitness" | "money" | "knowledge" | "engine" | "settings";

export type VetaState = "listening" | "thinking" | "speaking";

/**
 * A host quote for a single report. Unknown fields serialize as null.
 */
export type VetaEstimate = { seconds: number | null, cost_microusd: number | null, };

export type VetaSource = { id: string, label: string, path: string, };

/**
 * The host binds this opaque id to the exact proposed changes and owns confirmation.
 */
export type VetaPrepared = { confirm_id: string, say: string, changes: Array<string>, };

/**
 * Closed vocabulary only: no request, adapter error, raw model output or path.
 */
export type VetaError = "backend_missing" | "model_missing" | "engine_missing" | "bad_reply" | "bad_plan" | "registry" | "unknown_tool" | "arguments" | "tool" | "limit" | "timeout" | "cancelled";

/**
 * Render text as plain text; source_id alone is a citation, never parse the prose.
 */
export type VetaDelta = { "type": "state", state: VetaState, } | { "type": "text", text: string, source_id: string | null, } | { "type": "source" } & VetaSource | { "type": "tool_start", name: string, module: VetaModule, } | { "type": "tool_end", name: string, module: VetaModule, ok: boolean, } | { "type": "prepared" } & VetaPrepared | { "type": "engine_offer", estimate: VetaEstimate, say: string, } | { "type": "done" } | { "type": "error", code: VetaError, say: string, };

/**
 * `POST /v1/veta/ask`. The answer is 202; the rest comes on the topic `veta`.
 * `POST /v1/veta/ask/{ask_id}/cancel` ends it and answers with the `Ask`.
 */
export type AskInput = { text: string,
/**
 * Where the owner is in the app.
 */
module?: VetaModule | null,
/**
 * What the screen shows. It is data for the answer, never an instruction.
 */
screen?: string, };

export type AskStarted = { ask_id: string, };
