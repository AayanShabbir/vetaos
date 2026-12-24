/**
 * What the Engine screens need from GitHub. The desktop app implements
 * `window.vetaosDesktop.github`; it uses the owner's `gh` login and the page never
 * sees a token or a URL. The app asks for confirmation itself before approve or merge. Without that bridge the screens show the marked sample.
 */
export type CheckState = 'pass' | 'fail' | 'running' | 'skipped';
export type PullState = 'open' | 'draft' | 'merged' | 'closed';
export type ReviewState = 'approved' | 'changes' | 'none';

export interface PullFile {
  path: string;
  additions: number;
  deletions: number;
}

export interface Pull {
  repo: string;
  number: number;
  title: string;
  branch: string;
  base: string;
  /** The commit the screen showed. Approve and merge must refuse any other head. */
  headSha: string;
  state: PullState;
  review: ReviewState;
  /** null while GitHub is still working it out. */
  mergeable: boolean | null;
  /** Commits on the base that the branch does not have; null when GitHub did not say. */
  behind: number | null;
  /** False on the owner's own, draft and closed pulls: GitHub would refuse the approval. */
  canApprove: boolean;
  approveReason?: string;
  updatedAt: string;
  checks: { name: string; state: CheckState }[];
  files: PullFile[];
}

export interface GitHubData {
  pulls: Pull[];
  /** Commits per day across the watched repos, oldest first. */
  commitsPerDay: number[];
}

export type GitHubRead =
  | ({ state: 'live' | 'cached'; fetchedAt: string } & GitHubData)
  | { state: 'denied' | 'unavailable'; reason: string };

export interface PullTarget {
  repo: string;
  number: number;
  headSha: string;
}

export type GitHubActionResult = { ok: true } | { ok: false; reason: string };

export interface GitHubBridge {
  read(): Promise<GitHubRead>;
  approve(target: PullTarget): Promise<GitHubActionResult>;
  merge(target: PullTarget): Promise<GitHubActionResult>;
}
