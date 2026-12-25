import type { NamedAction } from '../../../actions/namedActions';
import type { Source } from '../../../components/deck';
import { Btn, Meta, StateChip } from '../../../components/kit/kit';
import type { Pull } from '../github/githubContract';
import type { Evidence, Stance } from './evidence';
import { FreshPanel } from './FreshPanel';
import { readLines } from './lineMap';
import { placeName } from './RiskScore';
import { STANCE } from './stance';
import view from './EngineApprovalView.module.css';
import styles from './Reviewers.module.css';

const ORDER: readonly Stance[] = ['agree', 'disagree', 'silent'];
const SHORT: Record<Stance, string> = { agree: 'agree', disagree: 'disagree', silent: 'silent' };
const GITHUB: Record<Pull['review'], string> = {
  approved: 'GitHub says: approved.',
  changes: 'GitHub says: changes are asked.',
  none: 'GitHub says: no review yet.',
};

/** Who agrees, who does not, and their own words. */
export function Reviewers({
  evidence,
  pull,
  source,
  onPlace,
}: {
  evidence: Evidence | null;
  pull: Pull | undefined;
  source: Source;
  onPlace: NamedAction;
}) {
  const reviews = evidence?.reviews ?? null;
  const lineOf = (path: string, line: number) => {
    const lines = evidence?.files.find((file) => file.path === path)?.lines;
    const at = lines ? readLines(lines)[line] : undefined;
    return at?.now ?? at?.old ?? null;
  };
  return (
    <FreshPanel title="Reviewers" source={source} data-testid="g03-reviewers" className={reviews ? undefined : view.fit}>
      {reviews ? (
        <>
          <div className={styles.tally}>
            {ORDER.map((stance) => {
              const count = reviews.filter((review) => review.stance === stance).length;
              return (
                <span key={stance} data-stance={stance} style={{ flexGrow: count }}>
                  {`${count} ${SHORT[stance]}`}
                </span>
              );
            })}
          </div>
          <ul className={styles.list}>
            {reviews.map((review) => {
              const at = review.at;
              const line = at ? lineOf(at.path, at.line) : null;
              return (
                <li key={review.who} data-stance={review.stance}>
                  <b>{review.who}</b>
                  <StateChip tone={STANCE[review.stance].tone}>{STANCE[review.stance].word}</StateChip>
                  {review.quote ? <q>{review.quote}</q> : null}
                  {at ? (
                    <Btn variant="quiet" className={styles.at} action={onPlace} arg={placeName(at)}>
                      {`${at.path}${line === null ? '' : `, line ${line}`}`}
                    </Btn>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      ) : pull ? (
        <Meta>{GITHUB[pull.review]}</Meta>
      ) : null}
    </FreshPanel>
  );
}
