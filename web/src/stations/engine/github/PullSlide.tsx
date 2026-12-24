import { SlideIn } from '../../../components/kit/kit';
import { PullReview } from './PullReview';
import styles from './PullReview.module.css';

/** The pull request review (checks, files, approve and merge) in a side panel. */
export function PullSlide({ chosenKey, onClose }: { chosenKey: string | null; onClose: () => void }) {
  return (
    <SlideIn
      className={styles.slide}
      open={chosenKey !== null}
      onClose={onClose}
      aria-label="Pull request detail"
      data-testid="pull-detail"
      title="Pull request"
    >
      {chosenKey !== null ? <PullReview key={chosenKey} /> : null}
    </SlideIn>
  );
}
