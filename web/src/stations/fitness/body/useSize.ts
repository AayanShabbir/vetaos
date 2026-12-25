import { useCallback, useState } from 'react';

/** Width and height of an element in whole pixels. The deck's `useWidth` knows the width only. */
export function useSize<T extends Element>(fallback: { width: number; height: number }) {
  const [size, setSize] = useState(fallback);
  const { width, height } = fallback;
  const ref = useCallback(
    (element: T | null) => {
      if (!element) return;
      const read = () => {
        const next = {
          width: Math.floor(element.clientWidth) || width,
          height: Math.floor(element.clientHeight) || height,
        };
        setSize((old) => (old.width === next.width && old.height === next.height ? old : next));
      };
      read();
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(read);
      observer.observe(element);
      return () => observer.disconnect();
    },
    [width, height],
  );
  return [ref, size] as const;
}
