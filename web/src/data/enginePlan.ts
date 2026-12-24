/**
 * Plan workspace data. The Engine reads plans from a typed local source today;
 * a GitHub-backed implementation can replace `planFixture` behind `PlanDataSource`
 * without touching the views. Everything here is the single, clearly labelled
 * sample dataset for the Plan area.
 */

export type PlanRole = 'Architect' | 'Researcher' | 'Engineer' | 'Verifier';

export type PlanTaskStatus = 'complete' | 'ready' | 'waiting';

export interface PlanAcceptanceCriterion {
  id: string;
  text: string;
  met: boolean;
}

export interface PlanCheck {
  id: string;
  text: string;
  result: string | null;
}

export interface PlanTask {
  id: string;
  title: string;
  role: PlanRole;
  status: PlanTaskStatus;
  dependsOn: string[];
  scope: string;
  acceptance: PlanAcceptanceCriterion[];
  latestEdit: { role: PlanRole; revision: number; note: string };
  /** Architect tasks: the decisions taken when the task closed. */
  decisions?: readonly string[];
  /** Researcher tasks: the questions this task answered. */
  questionIds?: readonly string[];
  /** Engineer tasks: harness and budget when assigned. */
  harness?: string;
  budget?: string;
  /** Verifier tasks: each check and its recorded result. */
  checks?: readonly PlanCheck[];
}

export type PlanQuestionStatus = 'open' | 'finding-ready';

export interface PlanQuestion {
  id: string;
  question: string;
  status: PlanQuestionStatus;
  linkedTaskId: string;
  findingId?: string;
}

export interface PlanSource {
  id: string;
  kind: string;
  title: string;
  quote: string;
}

export interface PlanFinding {
  id: string;
  questionId: string;
  title: string;
  body: string;
  limitation: string;
  sourceIds: string[];
  linkedTaskId: string;
  criterionAdded: string;
}

export interface PlanDispatch {
  status: 'not-dispatched';
  scopeTaskIds: string[];
  assignedRole: PlanRole;
  harness: string;
  nextStep: string;
}

export interface PlanDataset {
  /** The one provenance marker for the whole sample set. */
  provenance: 'Sample';
  project: { id: string; name: string; subtitle: string; revision: number };
  roles: Record<PlanRole, string>;
  tasks: PlanTask[];
  questions: PlanQuestion[];
  findings: PlanFinding[];
  sources: PlanSource[];
  dispatch: PlanDispatch;
}

export interface PlanDataSource {
  getPlan(): PlanDataset;
}

export const PLAN_ROLES: readonly PlanRole[] = [
  'Architect',
  'Researcher',
  'Engineer',
  'Verifier',
];

export const PLAN_SAMPLE: PlanDataset = {
  provenance: 'Sample',
  project: {
    id: 'export-diagnostics',
    name: 'Export diagnostics',
    subtitle: 'Plan a downloadable diagnostics bundle with a reviewable file list.',
    revision: 3,
  },
  roles: {
    Architect: 'Sets scope, dependencies and acceptance criteria.',
    Researcher: 'Records findings and links evidence to affected tasks.',
    Engineer: 'Breaks work down and implements approved tasks.',
    Verifier: 'Defines checks and records evidence against criteria.',
  },
  tasks: [
    {
      id: 'P-01',
      title: 'Lock goal and scope',
      role: 'Architect',
      status: 'complete',
      dependsOn: [],
      scope: 'State what the export is for and what is out of scope.',
      acceptance: [
        { id: 'P-01-a1', text: 'Goal and limits are written down.', met: true },
      ],
      latestEdit: { role: 'Architect', revision: 1, note: 'Scope locked.' },
      decisions: ['Export stays local to this machine.', 'Only files named in the manifest are exported.'],
    },
    {
      id: 'P-02',
      title: 'Split the work',
      role: 'Architect',
      status: 'complete',
      dependsOn: ['P-01'],
      scope: 'Split the work into research questions and build steps.',
      acceptance: [
        { id: 'P-02-a1', text: 'Each question has an owner.', met: true },
      ],
      latestEdit: { role: 'Architect', revision: 1, note: 'Two research questions opened.' },
      decisions: ['Two research questions, one per researcher task.', 'Every question names the task it feeds.'],
    },
    {
      id: 'P-03',
      title: 'Compare bundle contents',
      role: 'Researcher',
      status: 'complete',
      dependsOn: ['P-02'],
      scope: 'List what other tools include in a diagnostics bundle and why.',
      acceptance: [
        { id: 'P-03-a1', text: 'Name the common bundle files.', met: true },
      ],
      latestEdit: { role: 'Researcher', revision: 2, note: 'Attached the comparison finding.' },
      questionIds: ['R-01'],
    },
    {
      id: 'P-04',
      title: 'Check how secrets leak',
      role: 'Researcher',
      status: 'complete',
      dependsOn: ['P-02'],
      scope: 'Find where sensitive values can end up in exported files.',
      acceptance: [
        { id: 'P-04-a1', text: 'List the fields that can hold secrets.', met: true },
      ],
      latestEdit: { role: 'Researcher', revision: 2, note: 'Listed the risky fields.' },
      questionIds: ['R-02'],
    },
    {
      id: 'P-05',
      title: 'Define export contract',
      role: 'Architect',
      status: 'ready',
      dependsOn: ['P-03', 'P-04'],
      scope: 'Specify the bundle manifest and what must never be exported.',
      acceptance: [
        { id: 'P-05-a1', text: 'List each included file and its purpose.', met: false },
        { id: 'P-05-a2', text: 'Specify how sensitive values are excluded.', met: false },
      ],
      latestEdit: { role: 'Architect', revision: 3, note: 'Added the manifest requirement.' },
      decisions: ['Write the manifest before any bundle file.', 'Exclude every field identified as sensitive.'],
    },
    {
      id: 'P-06',
      title: 'Build export action',
      role: 'Engineer',
      status: 'waiting',
      dependsOn: ['P-05'],
      scope: 'Implement the export action against the approved contract.',
      acceptance: [
        { id: 'P-06-a1', text: 'Export writes the manifest first.', met: false },
        { id: 'P-06-a2', text: 'Failures leave no partial bundle.', met: false },
      ],
      latestEdit: { role: 'Engineer', revision: 3, note: 'Waiting on P-05.' },
      harness: 'Codex',
      budget: '2 h · 40k tokens',
    },
    {
      id: 'P-07',
      title: 'Build review list',
      role: 'Engineer',
      status: 'waiting',
      dependsOn: ['P-05'],
      scope: 'Show the file list before the bundle is written.',
      acceptance: [
        { id: 'P-07-a1', text: 'Every file is listed before export.', met: false },
      ],
      latestEdit: { role: 'Engineer', revision: 3, note: 'Waiting on P-05.' },
      harness: 'Claude',
    },
    {
      id: 'P-08',
      title: 'Check bundle contents',
      role: 'Verifier',
      status: 'waiting',
      dependsOn: ['P-06', 'P-07'],
      scope: 'Verify every exported file against the acceptance criteria.',
      acceptance: [
        { id: 'P-08-a1', text: 'Each file is checked and recorded.', met: false },
      ],
      latestEdit: { role: 'Verifier', revision: 3, note: 'Waiting on P-06 and P-07.' },
      checks: [
        { id: 'V-01', text: 'Every exported file is listed in the manifest.', result: null },
        { id: 'V-02', text: 'No flagged sensitive field reaches the bundle.', result: null },
      ],
    },
  ],
  questions: [
    {
      id: 'R-01',
      question: 'What belongs in the bundle?',
      status: 'finding-ready',
      linkedTaskId: 'P-05',
      findingId: 'F-01',
    },
    {
      id: 'R-02',
      question: 'What should be excluded?',
      status: 'open',
      linkedTaskId: 'P-05',
    },
  ],
  findings: [
    {
      id: 'F-01',
      questionId: 'R-01',
      title: 'Make the bundle contents reviewable',
      body: 'Include a manifest that names each file and its purpose. A user should be able to review the list before creating the bundle.',
      limitation:
        "The brief doesn't identify which fields may contain sensitive values. Track exclusions separately in R-02.",
      sourceIds: ['S-01'],
      linkedTaskId: 'P-05',
      criterionAdded: 'List each included file and its purpose.',
    },
  ],
  sources: [
    {
      id: 'S-01',
      kind: 'Project note',
      title: 'Example project brief',
      quote: 'Make the bundle contents clear before anyone exports it.',
    },
  ],
  dispatch: {
    status: 'not-dispatched',
    scopeTaskIds: ['P-05'],
    assignedRole: 'Architect',
    harness: 'Chosen at dispatch',
    nextStep: 'Approval sends one task to the selected harness. Downstream tasks stay undispatched.',
  },
};

export const planFixture: PlanDataSource = {
  getPlan: () => PLAN_SAMPLE,
};
