import { useCallback, useState } from 'react';

/** The inner size of an element in whole pixels. The deck's own hook knows the width only. */
export function useBox<T extends HTMLElement>(width: number, height: number) {
  const [box, setBox] = useState({ width, height });
  const ref = useCallback(
    (element: T | null) => {
      if (!element) return;
      const read = () =>
        setBox({
          width: Math.floor(element.clientWidth) || width,
          height: Math.floor(element.clientHeight) || height,
        });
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
