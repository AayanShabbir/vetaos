import { useCallback, useState } from 'react';

/** The inner size of an element. The deck's `useWidth` reads the width only; the runway fills both ways. */
export function useBox<T extends HTMLElement>(fallback: { width: number; height: number }) {
  const [box, setBox] = useState(fallback);
  const { width: fallbackWidth, height: fallbackHeight } = fallback;
  const ref = useCallback(
    (element: T | null) => {
      if (!element) return;
      const read = () => {
        const width = Math.floor(element.clientWidth) || fallbackWidth;
        const height = Math.floor(element.clientHeight) || fallbackHeight;
        setBox((old) => (old.width === width && old.height === height ? old : { width, height }));
      };
      read();
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(read);
      observer.observe(element);
      return () => observer.disconnect();
    },
    [fallbackWidth, fallbackHeight],
  );
  return [ref, box] as const;
}
