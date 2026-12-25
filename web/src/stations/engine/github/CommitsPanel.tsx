import { pressAction } from '../../../actions/namedActions';
import { Btn, Meta, Row } from '../../../components/kit/kit';
import { Ago } from './Ago';
import { dayOf, shortSha, type Unreleased } from './deckModel';
import styles from './panels.module.css';
import { dayName } from './YearPanel';

/** What is on `main` and not released, the newest first, with who or what wrote it. */
export function CommitsPanel({
  line,
  day,
  picked,
  from,
}: {
  line: Unreleased | null;
  day: string | null;
  picked: string | null;
  from: string | null;
}) {
  if (!line) return <Meta>No commits were read for this repository.</Meta>;
  const since = line.tag ? `since ${line.tag}` : line.hasRelease ? 'since the last release' : 'and there is no release yet';
  const commits = line.commits?.filter((commit) => day === null || dayOf(commit.at) === day) ?? null;
  return (
    <>
      <div className={styles.commitHead}>
        <Meta>{`${line.count ?? 'An unknown number of'} commits ${since}`}</Meta>
        {day ? (
          <Btn onClick={() => pressAction('github.day', '')} data-action="github.day">
            {dayName(day)} · clear
          </Btn>
        ) : null}
      </div>
      {commits?.length ? (
        <ol className={styles.graph} aria-label="Commits not released">
          {commits.map((commit) => (
            <li key={commit.sha} data-who={commit.kind}>
              <Row
                title={commit.title}
                trailing={<Meta>{commit.kind}</Meta>}
                meta={
                  <>
                    {shortSha(commit.sha)} · {commit.author ?? 'author not known'} · <Ago at={commit.at} from={from} />
                  </>
                }
                selected={picked === commit.sha}
                data-action="github.pick"
                onClick={() => pressAction('github.pick', `commit ${commit.sha}`)}
              />
            </li>
          ))}
        </ol>
      ) : (
        <Meta>
          {!commits
            ? 'The commits themselves are not known, only how many.'
            : day
              ? `No unreleased commit on ${dayName(day)}. Titles are read for unreleased commits only.`
              : 'Everything on main is released.'}
        </Meta>
      )}
    </>
  );
}
