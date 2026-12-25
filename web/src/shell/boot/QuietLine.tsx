import { useLayoutEffect, useRef, type ReactNode } from 'react';
import styles from './ColdStart.module.css';
import { findFreePlace, takenBoxes } from './quietPlace';

/** The cold start for reduced motion: one line over a usable app, where it covers no word and no control. */
export function QuietLine({ children }: { children: ReactNode }) {
  const line = useRef<HTMLParagraphElement>(null);
  const speaking = children !== null;

  useLayoutEffect(() => {
    const element = line.current;
    if (!element || !speaking) return;
    const place = () => {
      const size = element.getBoundingClientRect();
      const free = findFreePlace(size, window.innerWidth, takenBoxes(element));
      // Nothing free: the style sheet's place, top middle.
      element.style.left = free ? `${free.left + size.width / 2}px` : '';
      element.style.top = free ? `${free.top}px` : '';
    };
    place();
    // The screen under it may still be loading, so look again when something arrives, at most once a frame.
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const watcher = new MutationObserver(later);
    watcher.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      window.removeEventListener('resize', later);
    };
  }, [speaking]);

  return (
    <p ref={line} className={styles.quiet} role="status" data-testid="cold-start" data-plan="line" data-empty={!speaking || undefined}>
      {children}
    </p>
  );
}
