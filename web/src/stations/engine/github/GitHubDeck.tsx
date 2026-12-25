import { useEffect, useMemo, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel, Tick, Truth, type Source } from '../../../components/deck';
import { Btn, Meta, PageHeading, Segments, type DiagnosticSource } from '../../../components/kit/kit';
import { useWide } from '../shared/useWide';
import { CommitsPanel } from './CommitsPanel';
import { isDay, runsNote, shortRepo, shownPulls, staleNote, verdictOf, wasRead, type DeckCommit, type DeckData, type DeckIssue } from './deckModel';
import styles from './GitHubDeck.module.css';
import { IssuesPanel } from './IssuesPanel';
import { MergeLine } from './MergeLine';
import { Missing, type MissingPart } from './Missing';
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

/** Every part with its name, and what stands there once it is known. */
const PARTS: readonly { key: 'pulls' | 'actions' | 'issues' | 'year' | 'unreleased' | 'rate'; name: string; shows: string }[] = [
  { key: 'pulls', name: 'Pull requests', shows: 'what can merge, and what is stuck where' },
  { key: 'actions', name: 'Actions', shows: 'runs, slowest jobs, flaky tests' },
  { key: 'issues', name: 'Issues', shows: 'open ones by label and age' },
  { key: 'year', name: 'Commits by day', shows: 'a year, by people and by agents' },
  { key: 'unreleased', name: 'Release line', shows: 'what is on main and not released' },
  { key: 'rate', name: 'Calls left', shows: 'how often GitHub can be asked this hour' },
];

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

/** One badge says enough for two parts when both are live, or are from the same moment. */
const sameAge = (a: Source, b: Source) => a.state === b.state && (a.state === 'live' || a.asOf === b.asOf);

/** What the app can do once a source for it exists. Until then the button is there and says why it is off. */
export interface GitHubDeckLinks {
  /** The attempt is null when only the list of flaky jobs knows the run. It starts work on GitHub, so ask first. */
  runAgain?: (run: RunFacts['run'], repo: string) => void;
  planTask?: (issue: DeckIssue) => void;
  openDiff?: (commit: DeckCommit, repo: string) => void;
}

export interface GitHubDeckProps extends GitHubDeckLinks {
  /** What `veta-github deck` printed. Leave it out while nothing passes it on. */
  json?: unknown;
  /** The heading of the tab. The Engine can give its own, which knows the ledger too. */
  heading?: ComponentType<ComponentProps<typeof PageHeading>>;
  onClose?: () => void;
}

/** Engine, GitHub: what can be merged, what is stuck, and what is on main but not released. */
export function GitHubDeck({ json, heading: Heading = PageHeading, onClose, runAgain, planTask, openDiff }: GitHubDeckProps) {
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
        // After what is open, so that the screen still opens on that.
        ...all.map((pull) => pull.repo),
        ...(view.issues.data?.items ?? []).map((issue) => issue.repo),
      ]),
    ],
    [all, view],
  );
  const pickedPull = pick?.kind === 'pull' ? all.find((pull) => pull.key === pick.id) : undefined;
  const wanted = repoChoice ?? pickedPull?.repo;
  const repo = wanted && repos.includes(wanted) ? wanted : (repos[0] ?? null);
  const { open, list } = shownPulls(all.filter((pull) => pull.repo === repo));
  const known = list.length > 0 || wasRead(view.pulls, repo);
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
        blocked: (arg) => (arg === '' || isDay(arg) ? null : 'A day looks like 2026-12-24.'),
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
          if (found) runAgain?.(found.run, found.repo);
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
  const runs = view.actions.data?.matrix.find((one) => one.repo === repo)?.rows;
  const found = view.issues.data?.items.filter((issue) => issue.repo === repo);
  const issues = found?.length || wasRead(view.issues, repo) ? found : undefined;

  const panels: Record<Tab, { source: Source; note: string; body: ReactNode }> = {
    actions: {
      source: view.actions.source,
      note: runs ? runsNote(runs) : 'not known',
      body: view.actions.data ? <RunsPanel data={view.actions.data} repo={repo} picked={id('run')} /> : null,
    },
    issues: {
      source: view.issues.source,
      note: issues ? `${issues.length} open, ${staleNote(issues)}` : 'not known',
      body: issues ? <IssuesPanel issues={issues} staleAfter={view.issues.data?.staleAfterDays ?? null} picked={id('issue')} /> : view.issues.data ? <Meta>The issues of this repository were not read.</Meta> : null,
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
              <Meta>{known ? 'No pull requests.' : pullsKnown ? 'The pull requests of this repository were not read.' : 'No pull request is shown.'}</Meta>
            ),
          };

  const sources = PARTS.map(({ key, name }): DiagnosticSource => {
    const { source } = view[key];
    return {
      id: `github-${key}`,
      name,
      tone: TONE[source.state],
      state: source.state.toUpperCase(),
      detail: source.reason,
      ...(key === 'pulls' && bridge ? { reread: refresh } : {}),
    };
  });
  const missing = PARTS.filter(({ key }) => view[key].source.state === 'unknown').map(
    ({ key, name, shows }): MissingPart => ({ name, shows, reason: view[key].source.reason ?? 'reason not given' }),
  );
  // With nothing to show there is one picture that says so, not six empty frames.
  const nothing = PARTS.every(({ key }) => key === 'rate' || view[key].data === null);
  const lost = (name: Tab) => panels[name].source.state === 'unknown';
  const facts = !known ? 'Pull requests not known' : open ? `${list.length} open in ${shortRepo(repo ?? '')}` : list.length ? 'None open · recent' : 'No pull requests';
  const tools = (
    <>
      {repos.length > 1 ? (
        <div className={styles.repos}>
          <Segments<string>
            ariaLabel="Repository"
            value={repo ?? ''}
            onSelect={(value) => actions.repo.run(value)}
            options={repos.map((name) => ({ value: name, label: shortRepo(name) }))}
          />
        </div>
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
  );

  return (
    <div className={styles.deck} data-testid="github-deck">
      {onClose ? (
        // Over another screen the names of PageHeading are taken: that screen's own Diagnostics would lose them.
        <header className={styles.bar}>
          <h1>GitHub</h1>
          <Meta>{facts}</Meta>
          <div className={styles.tools}>{tools}</div>
        </header>
      ) : (
        <Heading title="GitHub" facts={facts} sources={sources} actions={tools} />
      )}

      <div className={styles.stage} data-parts={nothing ? 1 : wide && !lost('commits') ? 3 : 2}>
        <Panel hero className={styles.hero} title="On the way to main" source={view.pulls.source}>
          <MergeLine
            pulls={list}
            known={known}
            open={open}
            line={line}
            lineSource={view.unreleased.source}
            sameSource={sameAge(view.unreleased.source, view.pulls.source)}
            picked={picked}
            day={day}
            page={page}
            from={from}
            missing={nothing ? <Missing parts={missing} /> : null}
          />
        </Panel>
        {nothing ? null : (
          <Panel className={styles.detail} title={detail.title} source={detail.source} data-testid="github-detail">
            {detail.body}
          </Panel>
        )}
        {wide && !lost('commits') ? panel('commits', styles.commits) : null}
      </div>

      {nothing ? null : wide ? (
        <div className={styles.lower}>
          {(['actions', 'issues', 'year'] as const).filter((name) => !lost(name)).map((name) => panel(name, styles[name]))}
          {missing.length ? (
            <Panel className={styles.unknown} title="Not known" source={{ state: 'unknown', asOf: null, reason: 'each part says why' }}>
              <Missing parts={missing} />
            </Panel>
          ) : null}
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
