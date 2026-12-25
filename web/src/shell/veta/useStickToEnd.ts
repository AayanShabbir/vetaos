import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * Follows a growing log while the reader is at its end, and leaves the page still once they scroll up.
 * `version` changes with the content.
 */
export function useStickToEnd(version: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const top = useRef(0);
  const [away, setAway] = useState(false);

  // Read back at once: the scroll event comes later, and the reader can scroll up before it does.
  const jump = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    top.current = el.scrollTop;
  }, []);

  const toEnd = useCallback(() => {
    stuck.current = true;
    setAway(false);
    jump();
  }, [jump]);

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el || !el.clientHeight) return;
    const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop <= 2;
    stuck.current = atEnd || (stuck.current && el.scrollTop >= top.current);
    top.current = el.scrollTop;
    setAway(!stuck.current);
  }, []);

  useLayoutEffect(() => {
    if (stuck.current) jump();
  }, [jump, version]);

  // A resize keeps the end in view. A closed drawer has no height and can lose its place, so it gets it back.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const was = height;
      height = el.clientHeight;
      if (!height) return;
      if (stuck.current) jump();
      else if (!was) el.scrollTop = top.current;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [jump]);

  return { ref, onScroll, away, toEnd };
}
