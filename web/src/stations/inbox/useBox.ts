import { useCallback, useState } from 'react';

export interface Box {
  width: number;
  height: number;
}

/** The inner size of an element in whole pixels. The deck has only the width. */
export function useBox<T extends HTMLElement>(fallback: Box) {
  const [box, setBox] = useState(fallback);
  const { width, height } = fallback;
  const ref = useCallback(
    (element: T | null) => {
      if (!element) return;
      const read = () => {
        const next = {
          width: Math.floor(element.clientWidth) || width,
          height: Math.floor(element.clientHeight) || height,
        };
        setBox((old) => (old.width === next.width && old.height === next.height ? old : next));
      };
      read();
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(read);
      observer.observe(element);
      return () => observer.disconnect();
    },
    [width, height],
  );
  return [ref, box] as const;
}
