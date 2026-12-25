import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel, Tick, Truth, type Source } from '../../../components/deck';
import { Btn, Meta, PageHeading, Segments, type DiagnosticSource } from '../../../components/kit/kit';
import { useWide } from '../shared/useWide';
import { CommitsPanel } from './CommitsPanel';
import { shortRepo, shownPulls, verdictOf, type DeckCommit, type DeckData, type DeckIssue, type DeckRun } from './deckModel';
import styles from './GitHubDeck.module.css';
import { IssuesPanel } from './IssuesPanel';
import { MergeLine } from './MergeLine';
import { CommitDetail, IssueDetail, RunDetail, type RunFacts } from './Picked';
import { PullDetail } from './PullDetail';
import { pullPick } from './pullStatus';
import { RunsPanel } from './RunsPanel';
import { useGitHubDeck } from './useGitHubDeck';
import { usePullActs } from './usePullActs';
import { YearPanel, type YearWho } from './YearPanel';

type Kind = 'pull' | 'commit' | 'run' | 'issue';
type Tab = 'actions' | 'issues' | 'year' | 'commits';
interface Pick {
  kind: Kind;
  id: string;
}

const TABS: readonly Tab[] = ['actions', 'issues', 'year', 'commits'];
const TITLES: Record<Tab, string> = {
  actions: 'Actions',
  issues: 'Issues',
  year: 'A year of commits',
  commits: 'Not released',
};

const readPick = (arg: string): Pick | null => {
  const at = arg.indexOf(' ');
  const kind = arg.slice(0, at) as Kind;
  return ['pull', 'commit', 'run', 'issue'].includes(kind) ? { kind, id: arg.slice(at + 1) } : null;
};

/** A run in the table, with its workflow and commit, or what is known of it from the list of flaky jobs. */
function findRun(data: DeckData, id: string): RunFacts | null {
  const flaky = data.actions.data?.flaky?.filter((job) => String(job.failedRunId) === id) ?? [];
  for (const matrix of data.actions.data?.matrix ?? []) {
    for (const row of matrix.rows) {
      const at = row.cells.findIndex((cell) => cell !== null && String(cell.id) === id);
      if (at >= 0)
        return { run: row.cells[at]!, repo: matrix.repo, workflow: row.workflow, event: row.event, ...matrix.columns[at]!, flaky };
    }
  }
  const job = flaky[0];
  return job
    ? { run: { id: job.failedRunId, attempt: null, state: null, seconds: null }, repo: job.repo, workflow: job.workflow, event: null, sha: job.sha, branch: null, createdAt: job.failedAt, flaky }
    : null;
}

const TONE: Record<Source['state'], DiagnosticSource['tone']> = { live: 'ok', stale: 'wait', sample: 'idle', unknown: 'wait' };

/** What the app can do once a source for it exists. Until then the button is there and says why it is off. */
export interface GitHubDeckLinks {
  runAgain?: (run: DeckRun, repo: string) => void;
  planTask?: (issue: DeckIssue) => void;
  openDiff?: (commit: DeckCommit, repo: string) => void;
}

export interface GitHubDeckProps extends GitHubDeckLinks {
  /** What `veta-github deck` printed. Leave it out while nothing passes it on. */
  json?: unknown;
  onClose?: () => void;
}

/** Engine, GitHub: what can be merged, what is stuck, and what is on main but not released. */
export function GitHubDeck({ json, onClose, runAgain, planTask, openDiff }: GitHubDeckProps) {
  const wide = useWide();
  const { view, bridge, refresh } = useGitHubDeck(json);
  const [repoChoice, setRepoChoice] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(() => (pullPick.key ? { kind: 'pull', id: pullPick.key } : null));
  const [tabChoice, setTab] = useState<Tab | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [yearRepo, setYearRepo] = useState('all');
  const [who, setWho] = useState<YearWho>('total');
  const [page, setPage] = useState(0);

  const pullsKnown = view.pulls.data !== null;
  const all = useMemo(() => view.pulls.data ?? [], [view]);
  const own = useMemo(() => all.flatMap((pull) => (pull.own ? [pull.own] : [])), [all]);
  const acts = usePullActs(own, bridge, refresh);

  const repos = useMemo(
    () => [
      ...new Set([
        ...shownPulls(all).list.map((pull) => pull.repo),
        ...(view.unreleased.data ?? []).map((line) => line.repo),
        ...(view.actions.data?.matrix ?? []).map((one) => one.repo),
      ]),
    ],
    [all, view],
  );
  const pickedPull = pick?.kind === 'pull' ? all.find((pull) => pull.key === pick.id) : undefined;
  const wanted = repoChoice ?? pickedPull?.repo;
  const repo = wanted && repos.includes(wanted) ? wanted : (repos[0] ?? null);
  const { open, list } = shownPulls(all.filter((pull) => pull.repo === repo));
  // Without a choice the screen opens on what the owner can do now.
  const shownPull =
    pickedPull ?? list.find((pull) => verdictOf(pull).tone === 'ready') ?? list[0];
  const picked: Pick | null = pick && pick.kind !== 'pull' ? pick : shownPull ? { kind: 'pull', id: shownPull.key } : null;
  const line = view.unreleased.data?.find((one) => one.repo === repo) ?? null;
  const commits = useMemo(() => view.unreleased.data?.flatMap((one) => (one.commits ?? []).map((commit) => ({ commit, repo: one.repo }))) ?? [], [view]);

  const actions = useMemo(() => {
    const issueOf = (key: string) => view.issues.data?.items.find((issue) => issue.key === key);
    const commitOf = (sha: string) => commits.find((one) => one.commit.sha === sha);
    const runOf = (id: string) => findRun(view, id);
    const exists = ({ kind, id }: Pick) =>
      kind === 'pull' ? all.some((pull) => pull.key === id) : kind === 'issue' ? issueOf(id) : kind === 'commit' ? commitOf(id) : runOf(id);
    const named = {
      pick: {
        name: 'github.pick',
        label: (arg) => `Open ${arg || 'one pull request, issue, run or commit'}`,
        blocked: (arg) => {
          const next = readPick(arg);
          return next && exists(next) ? null : 'It is not on this screen.';
        },
        run: (arg) => {
          const next = readPick(arg)!;
          if (next.kind === 'pull') {
            pullPick.key = next.id;
            setRepoChoice(all.find((pull) => pull.key === next.id)?.repo ?? null);
          }
          setPick(next);
        },
      },
      repo: {
        name: 'github.repo',
        label: (arg) => `Show ${arg || 'one repository'}`,
        blocked: (arg) => (repos.includes(arg) ? null : 'This repository is not in the data.'),
        run: (arg) => {
          setRepoChoice(arg);
          setPick(null);
          setPage(0);
        },
      },
      view: {
        name: 'github.view',
        label: (arg) => `Show ${TITLES[arg as Tab] ?? 'one of the lower panels'}`,
        blocked: (arg) => (TABS.includes(arg as Tab) ? null : 'There is no such panel.'),
        run: (arg) => setTab(arg as Tab),
      },
      day: {
        name: 'github.day',
        label: (arg) => (arg ? `Filter the commits by ${arg}` : 'Clear the day filter'),
        blocked: (arg) => (arg === '' || /^\d{4}-\d{2}-\d{2}$/.test(arg) ? null : 'A day looks like 2026-12-24.'),
        run: (arg) => setDay(arg || null),
      },
      yearRepo: {
        name: 'github.yearRepo',
        label: (arg) => `Count the commits of ${arg || 'one repository'}`,
        blocked: (arg) =>
          arg === 'all' || view.year.data?.byRepo.some((one) => one.repo === arg) ? null : 'This repository has no year.',
        run: setYearRepo,
      },
      yearWho: {
        name: 'github.yearWho',
        label: (arg) => `Count the commits of ${arg === 'person' ? 'people' : arg === 'agent' ? 'agents' : 'everyone'}`,
        blocked: (arg) => (['total', 'person', 'agent'].includes(arg) ? null : 'Choose total, person or agent.'),
        run: (arg) => setWho(arg as YearWho),
      },
      more: { name: 'github.moreLanes', label: () => 'Show the next pull requests', run: () => setPage((n) => n + 1) },
      refresh: {
        name: 'github.refresh',
        label: () => 'Read GitHub again',
        blocked: () => (bridge ? null : 'Needs the desktop app.'),
        run: refresh,
      },
      runAgain: {
        name: 'github.runAgain',
        label: (arg) => `Start run ${arg} again`,
        blocked: (arg) => (!runAgain ? 'The desktop app cannot start a run yet.' : runOf(arg) ? null : 'This run is not on this screen.'),
        run: (arg) => {
          const found = runOf(arg);
          if (found) runAgain?.({ ...found.run, attempt: found.run.attempt ?? 1 }, found.repo);
        },
      },
      planTask: {
        name: 'github.planTask',
        label: (arg) => `Make a plan task from ${arg || 'an issue'}`,
        blocked: (arg) => (!planTask ? 'The plan can only be read in this version.' : issueOf(arg) ? null : 'This issue is not on this screen.'),
        run: (arg) => {
          const issue = issueOf(arg);
          if (issue) planTask?.(issue);
        },
      },
      openDiff: {
        name: 'github.openDiff',
        label: (arg) => `Open the diff of ${arg || 'a commit'}`,
        blocked: (arg) => (!openDiff ? 'No source sends the diff of a commit yet.' : commitOf(arg) ? null : 'This commit is not on this screen.'),
        run: (arg) => {
          const found = commitOf(arg);
          if (found) openDiff?.(found.commit, found.repo);
        },
      },
    } satisfies Record<string, NamedAction>;
    return named;
  }, [all, bridge, commits, openDiff, planTask, refresh, repos, runAgain, view]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);

  const id = (kind: Kind) => (picked?.kind === kind ? picked.id : null);
  const failedRuns = view.actions.data?.matrix.find((one) => one.repo === repo)?.rows.filter((row) => row.cells.find(Boolean)?.state === 'fail').length;
  const issues = view.issues.data?.items.filter((issue) => issue.repo === repo);
  const stale = issues?.filter((issue) => issue.stale).length;

  const panels: Record<Tab, { source: Source; note: string; body: ReactNode }> = {
    actions: {
      source: view.actions.source,
      note: failedRuns === undefined ? 'not known' : failedRuns ? `${failedRuns} failing now` : 'none failing now',
      body: view.actions.data ? <RunsPanel data={view.actions.data} repo={repo} picked={id('run')} /> : null,
    },
    issues: {
      source: view.issues.source,
      note: issues ? `${issues.length} open, ${stale} stale` : 'not known',
      body: issues ? <IssuesPanel issues={issues} staleAfter={view.issues.data?.staleAfterDays ?? null} picked={id('issue')} /> : null,
    },
    year: {
      source: view.year.source,
      note: '',
      body: view.year.data ? <YearPanel data={view.year.data} repo={yearRepo} who={who} day={day} /> : null,
    },
    commits: {
      source: view.unreleased.source,
      note: line ? `${line.count ?? 'not known'}` : 'not known',
      body: view.unreleased.data ? (
        <CommitsPanel line={line} day={day} picked={id('commit')} from={view.unreleased.source.state === 'sample' ? view.generatedAt : null} />
      ) : null,
    },
  };
  // Without a choice the first panel that knows something is open.
  const tab = tabChoice ?? TABS.find((name) => panels[name].source.state !== 'unknown') ?? 'actions';
  const panel = (name: Tab, className?: string) => (
    <Panel key={name} className={className} title={TITLES[name]} source={panels[name].source}>
      {panels[name].body}
    </Panel>
  );

  const from = view.unreleased.source.state === 'sample' ? view.generatedAt : null;
  const commit = picked?.kind === 'commit' ? commits.find((one) => one.commit.sha === picked.id) : undefined;
  const run = picked?.kind === 'run' ? findRun(view, picked.id) : null;
  const issue = picked?.kind === 'issue' ? view.issues.data?.items.find((one) => one.key === picked.id) : undefined;
  const detail: { title: string; source: Source; body: ReactNode } = commit
    ? { title: 'Commit', source: view.unreleased.source, body: <CommitDetail commit={commit.commit} repo={commit.repo} from={from} diff={actions.openDiff} /> }
    : run
      ? { title: 'Run', source: view.actions.source, body: <RunDetail facts={run} from={view.actions.source.state === 'sample' ? view.generatedAt : null} again={actions.runAgain} /> }
      : issue
        ? { title: 'Issue', source: view.issues.source, body: <IssueDetail issue={issue} plan={actions.planTask} /> }
        : {
            title: 'Pull request',
            source: view.pulls.source,
            body: shownPull ? (
              <PullDetail pull={shownPull} acts={acts} />
            ) : (
              <Meta>{pullsKnown ? 'No pull requests.' : 'No pull request is shown.'}</Meta>
            ),
          };

  const sources: DiagnosticSource[] = (
    [
      ['pulls', 'Pull requests', view.pulls.source],
      ['actions', 'Actions', view.actions.source],
      ['issues', 'Issues', view.issues.source],
      ['year', 'Commits by day', view.year.source],
      ['unreleased', 'Release line', view.unreleased.source],
      ['rate', 'Calls left', view.rate.source],
    ] as const
  ).map(([key, name, source]) => ({
    id: `github-${key}`,
    name,
    tone: TONE[source.state],
    state: source.state.toUpperCase(),
    detail: source.reason,
    ...(key === 'pulls' && bridge ? { reread: refresh } : {}),
  }));

  return (
    <div className={styles.deck} data-testid="github-deck">
      <PageHeading
        title="GitHub"
        facts={pullsKnown ? (open ? `${list.length} open in ${shortRepo(repo ?? '')}` : 'None open · recent') : 'Pull requests not known'}
        sources={sources}
        actions={
          <>
            {repos.length > 1 ? (
              <Segments<string>
                ariaLabel="Repository"
                value={repo ?? ''}
                onSelect={(value) => actions.repo.run(value)}
                options={repos.map((name) => ({ value: name, label: shortRepo(name) }))}
              />
            ) : null}
            <span className={styles.rate}>
              <Meta>Calls left</Meta>
              <Tick value={view.rate.data?.left ?? null} label="Calls left this hour" />
              {view.rate.data?.limit ? <Meta>{`of ${view.rate.data.limit.toLocaleString('en-US')}`}</Meta> : null}
              <span title={view.rate.source.reason}>
                <Truth source={{ ...view.rate.source, reason: view.rate.source.state === 'unknown' ? 'not sent' : undefined }} />
              </span>
            </span>
            {bridge ? <Btn action={actions.refresh}>Read again</Btn> : null}
            {onClose ? <Btn onClick={onClose}>Close</Btn> : null}
          </>
        }
      />

      <div className={styles.stage}>
        <Panel hero className={styles.hero} title="On the way to main" source={view.pulls.source}>
          <MergeLine
            pulls={list}
            known={pullsKnown}
            open={open}
            line={line}
            lineSource={view.unreleased.source}
            sameSource={view.unreleased.source.state === view.pulls.source.state}
            picked={picked}
            day={day}
            page={page}
            from={from}
          />
        </Panel>
        <Panel className={styles.detail} title={detail.title} source={detail.source} data-testid="github-detail">
          {detail.body}
        </Panel>
        {wide ? panel('commits', styles.commits) : null}
      </div>

      {wide ? (
        <div className={styles.lower}>
          {panel('actions')}
          {panel('issues')}
          {panel('year')}
        </div>
      ) : (
        <div className={styles.tray}>
          <Segments<Tab>
            ariaLabel="Lower panel"
            kind="tab"
            value={tab}
            onSelect={(value) => actions.view.run(value)}
            options={TABS.map((name) => ({
              value: name,
              label: panels[name].note ? `${TITLES[name]} · ${panels[name].note}` : TITLES[name],
              testId: `github-tab-${name}`,
            }))}
          />
          {panel(tab, styles.trayPanel)}
        </div>
      )}
    </div>
  );
}
