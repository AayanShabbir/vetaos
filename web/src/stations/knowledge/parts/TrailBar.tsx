import { useEffect, useRef } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import type { NamedAction } from '../../../actions/namedActions';
import { Btn, Meta } from '../../../components/kit/kit';
import type { Step, Via } from '../knowledgeSelection';
import { nameOf, type VaultIndex } from '../vault';
import styles from './parts.module.css';

const WORDS: Record<Via, string> = {
  start: 'start',
  map: 'on the map',
  link: 'by link',
  search: 'by search',
  stale: 'to check',
  orphan: 'no links',
  decision: 'decision',
  outline: 'outline',
  list: 'from the list',
};

/** The way to the open note. The numbers are the same as on the map, and each step goes back there. */
export function TrailBar({
  index,
  steps,
  open,
  back,
  goTo,
}: {
  index: VaultIndex;
  steps: readonly Step[];
  open: boolean;
  back: NamedAction;
  goTo: NamedAction;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    if (box) box.scrollLeft = box.scrollWidth;
  }, [steps]);
  return (
    <nav className={styles.trail} aria-label="How you got here" data-testid="knowledge-trail">
      <span className={styles.trailTitle}>How you got here</span>
      <Btn action={back} data-testid="knowledge-previous">
        <span aria-hidden="true">←</span> Previous note
      </Btn>
      {steps.length ? (
        <ol ref={list}>
          {steps.map((step, i) => {
            const note = index.byId.get(step.id);
            if (!note) return null;
            const last = i === steps.length - 1;
            return (
              <li key={i}>
                <Meta className={styles.via}>{WORDS[step.via]}</Meta>
                <ActionButton
                  className={styles.step}
                  action={goTo}
                  arg={String(i + 1)}
                  aria-current={last && open ? 'step' : undefined}
                >
                  <span className={styles.stepNumber}>{i + 1}</span>
                  {nameOf(note)}
                </ActionButton>
              </li>
            );
          })}
        </ol>
      ) : (
        <Meta>Nothing opened yet. Choose a note on the map.</Meta>
      )}
    </nav>
  );
}
