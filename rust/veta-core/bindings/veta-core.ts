// Made from rust/veta-core/src/wire.rs by `cargo test`. Do not edit.
// `null` means unknown, never zero and never empty.

export type Topic = "runs" | "tools" | "machines";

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

/**
 * The topic says which one it is.
 */
export type Item = Run | Tool | Machine;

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
kind: string, state: RunState, at: string, } | { "op": "resync", why: ResyncWhy, };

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
