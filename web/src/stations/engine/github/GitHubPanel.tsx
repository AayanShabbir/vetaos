import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Panel, Spark } from '../../../components/deck';
import { Btn, Meta, Row, RowList } from '../../../components/kit/kit';
import { CheckDots } from './CheckDots';
import { fromBridge, verdictOf } from './deckModel';
import styles from './github.module.css';
import { GitHubDeck } from './GitHubDeck';
import { Verdicts } from './MergeLine';
import { PullSlide } from './PullSlide';
import { listedPulls, pullKey, pullPick } from './pullStatus';
import { useGitHub } from './useGitHub';
import { sourceOf } from './useGitHubDeck';

const SHOWN = 4;

/** The whole GitHub screen over the current one. Escape or Close puts it away, and the sidebar stays in reach. */
function DeckOver({ onClose }: { onClose: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    frame.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div ref={frame} className={styles.over} role="dialog" aria-label="GitHub" tabIndex={-1} data-space="engine">
      <GitHubDeck onClose={onClose} />
    </div>,
    document.body,
  );
}

/** The small version for other screens: open pull requests with their checks, and the last days of commits. */
export function GitHubPanel({ className }: { className?: string }) {
  const github = useGitHub();
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const { open, list } = listedPulls(github.pulls);
  const days = github.commitsPerDay;
  const failed = github.source === 'denied' || github.source === 'unavailable';

  // Both have Approve and Merge under the same name, so only one of them may be on the screen.
  const openWhole = () => {
    setChosenKey(null);
    setWhole(true);
  };

  return (
    <>
      <Panel
        className={className}
        aria-label="GitHub"
        title="GitHub"
        source={sourceOf(github)}
      >
        <div className={styles.top}>
          <Meta>{failed ? 'No pull request is shown.' : open ? `${list.length} open` : list.length ? 'None open · recent' : 'No pull requests.'}</Meta>
          <Btn data-testid="github-open" onClick={openWhole}>
            Open GitHub
          </Btn>
        </div>
        <RowList aria-label="Pull requests">
          {list.slice(0, SHOWN).map((pull) => (
            <li key={pullKey(pull)}>
              <Row
                title={`#${pull.number} ${pull.title}`}
                meta={
                  <span className={styles.meta}>
                    <CheckDots checks={pull.checks} />
                    {pull.behind ? `${pull.behind} behind` : pull.branch}
                  </span>
                }
                trailing={<Verdicts verdict={verdictOf(fromBridge(pull))} />}
                onClick={() => {
                  pullPick.key = pullKey(pull);
                  setChosenKey(pullKey(pull));
                }}
              />
            </li>
          ))}
        </RowList>
        {list.length > SHOWN ? <Meta>{`${list.length - SHOWN} more in GitHub`}</Meta> : null}
        {days.length ? <Spark label="Commits by day" values={days} over={`${days.length} days`} /> : null}
      </Panel>
      <PullSlide chosenKey={chosenKey} onClose={() => setChosenKey(null)} />
      {whole ? <DeckOver onClose={() => setWhole(false)} /> : null}
    </>
  );
}
