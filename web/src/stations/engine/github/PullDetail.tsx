import { Btn, Meta } from '../../../components/kit/kit';
import { Ago } from './Ago';
import { stationsOf, checkColumns, many, verdictOf, type DeckPull } from './deckModel';
import type { PullFile } from './githubContract';
import { HoldBtn } from './HoldBtn';
import { Mark } from './Mark';
import { Verdicts } from './MergeLine';
import styles from './PullDetail.module.css';
import { isTestFile } from './pullStatus';
import { treemap } from './treemap';
import type { PullActs } from './usePullActs';

/** More tiles than this are too small to read. */
const TILES = 16;

const churn = (file: PullFile) => Math.max(1, file.additions + file.deletions);

function FileMap({ pull, files }: { pull: DeckPull; files: readonly PullFile[] }) {
  const sorted = [...files].sort((a, b) => churn(b) - churn(a)).slice(0, TILES);
  return (
    <ul className={styles.map} aria-label={`Files changed in #${pull.number}`}>
      {treemap(sorted, churn).map(({ item, x, y, w, h }) => (
        <li
          key={item.path}
          data-test={isTestFile(item.path) || undefined}
          style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }}
          title={`${item.path} · +${item.additions} −${item.deletions}`}
        >
          <span className={styles.removed} style={{ height: `${(item.deletions / churn(item)) * 100}%` }} />
          <b>{item.path.split('/').pop()}</b>
          <small>
            +{item.additions} −{item.deletions}
          </small>
        </li>
      ))}
    </ul>
  );
}

/** One pull request: what it waits for, what it changes, and the two things the owner can do. */
export function PullDetail({ pull, acts }: { pull: DeckPull; acts: PullActs }) {
  const stations = stationsOf(pull, checkColumns([pull], 12)).slice(0, -1);
  const { files } = pull;
  const reasons = [acts.approve, acts.merge].map((action) => action.blocked?.(pull.key) ?? null);
  const why = !acts.bridged
    ? 'Disabled · needs the desktop app.'
    : [...new Set(reasons.filter(Boolean))].join(' ') || 'The app asks before it sends.';
  const notice = acts.notice?.key === pull.key ? acts.notice.text : null;
  return (
    <>
      <div className={styles.head}>
        <strong>
          #{pull.number} {pull.title}
        </strong>
        <Verdicts key={pull.key} verdict={verdictOf(pull)} />
        <Meta>
          {pull.branch} → {pull.base}
          {pull.behind !== null ? ` · ${pull.behind} behind` : pull.state === 'open' || pull.state === 'draft' ? ' · how far behind is not known' : ''}
        </Meta>
        <Meta>
          {pull.author ? `by ${pull.author} · ` : ''}
          {pull.ageDays !== null ? `open for ${pull.ageDays} d` : <Ago at={pull.updatedAt} before="news" />}
        </Meta>
      </div>

      <ul className={styles.stations} aria-label={`What #${pull.number} has to pass`}>
        {stations.map((station) => (
          <li key={station.name}>
            <Mark state={station.state} />
            {station.word}
          </li>
        ))}
      </ul>

      <div className={styles.files}>
        <Meta>
          {files
            ? `${many(files.length, 'file')} · ${many(files.filter((f) => isTestFile(f.path)).length, 'test file')}${files.length > TILES ? ` · ${TILES} largest shown` : ''}`
            : 'Files not known: only the desktop app sends them.'}
        </Meta>
        {files?.length ? <FileMap pull={pull} files={files} /> : null}
        {files?.length ? (
          <Meta className={styles.key}>
            <i /> added <i data-removed="" /> removed
          </Meta>
        ) : null}
      </div>

      <div className={styles.acts}>
        <Btn
          action={acts.approve}
          arg={pull.key}
          data-testid="pull-approve"
          disabled={reasons[0] !== null}
        >
          Approve
        </Btn>
        {/* Another pull request or another commit under the finger ends the hold. */}
        <HoldBtn
          key={`${pull.key} ${pull.headSha}`}
          action={acts.merge.name}
          arg={pull.key}
          data-testid="pull-merge"
          disabled={reasons[1] !== null}
          title={reasons[1] ?? undefined}
          onShort={() => acts.say({ key: pull.key, text: 'Not sent. Hold Merge until its bar is full.' })}
        >
          Hold to merge
        </HoldBtn>
        <Meta className={styles.why}>{why}</Meta>
      </div>
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}
    </>
  );
}
