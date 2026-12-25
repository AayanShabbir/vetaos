/**
 * What the page may ask of `veta-core`. The desktop's main process owns the gateway, its token and every address;
 * the page only names an operation. In a browser there is no bridge, so the screens keep their marked sample.
 */
import type {
  ActionInputs, Ask, AskInput, AskStarted, AuditList, Done, FitBody, Frame, GithubDeck, Health, HealthSummary, Import,
  ImportStarted, Machine, Prepared, Problem, Run, RunAutopsy, SinceAnswer, Snapshot, Tool, ToolForecast, Topic,
  WorkoutSet, WorkoutSetInput, WorkoutSetPage,
} from '../../../rust/veta-core/bindings/veta-core';

export type * from '../../../rust/veta-core/bindings/veta-core';

/** Name: [arguments, answer]. */
export interface CoreReads {
  health: [Record<string, never>, Health];
  snapshot: [{ topic: Topic }, Snapshot];
  audit: [Record<string, never>, AuditList];
  since: [{ topic: Topic; seq: number }, SinceAnswer];
  autopsy: [{ run_id: string }, RunAutopsy];
  forecast: [{ tool: string }, ToolForecast];
  health_summary: [{ days?: number }, HealthSummary];
  fit_body: [{ at?: string }, FitBody];
  fit_sets: [{ limit?: number; before?: number }, WorkoutSetPage];
  github_deck: [Record<string, never>, GithubDeck];
}

export interface CoreWrites {
  fit_add: [WorkoutSetInput, WorkoutSet];
  fit_update: [WorkoutSetInput & { id: number }, WorkoutSet];
  fit_delete: [{ id: number }, null];
  /** The desktop shows its own file dialog. The page never sees or sends a path. `null`: the owner closed it. */
  health_import: [{ replace: boolean }, ImportStarted | null];
  ask: [AskInput, AskStarted];
  ask_cancel: [{ ask_id: string }, Ask];
  prepare: [{ [K in keyof ActionInputs]: { name: K; input: ActionInputs[K] } }[keyof ActionInputs], Prepared];
  /**
   * Only for a `confirm_id` that this app prepared or was offered. The desktop asks the owner once more in its own
   * dialog with the words of that `Prepared`. `null`: the owner said no, and nothing was done.
   */
  confirm: [{ confirm_id: string }, Done | null];
}

export type CoreAnswer<T> = { ok: true; value: T } | { ok: false; problem: Problem };

export type CoreLinkState = 'off' | 'starting' | 'up' | 'down';

export interface CoreLink {
  /** `off`: no gateway is set up, or this is a browser. Only then may a screen show its sample. */
  state: CoreLinkState;
  /** One sentence for people, when there is something to say. */
  say: string | null;
  /** Since when, RFC 3339. */
  since: string | null;
}

/** `window.vetaosDesktop.core` */
export interface CoreBridge {
  read<K extends keyof CoreReads>(name: K, args: CoreReads[K][0]): Promise<CoreAnswer<CoreReads[K][1]>>;
  write<K extends keyof CoreWrites>(name: K, args: CoreWrites[K][0]): Promise<CoreAnswer<CoreWrites[K][1]>>;
  /** Every frame of every topic from now on. The desktop resumes its connection itself. */
  onFrame(listener: (frame: Frame) => void): () => void;
  link(): Promise<CoreLink>;
  onLink(listener: (link: CoreLink) => void): () => void;
}

export interface TopicItems {
  runs: Run;
  tools: Tool;
  machines: Machine;
  health: Import;
  veta: Ask;
}
