import { useCallback, useState } from 'react';

const STEP = 8;
const CALM_MS = 120;

export interface Box {
  width: number;
  height: number;
}

/**
 * The inner size of an element, or null before it is measured. While a window is being dragged it waits
 * for a calm moment, because each new size costs a new layout. Without a size (no layout engine) it
 * gives `fallback`.
 */
export function useBox<T extends HTMLElement>({ width: spareWidth, height: spareHeight }: Box) {
  const [box, setBox] = useState<Box | null>(null);
  const ref = useCallback(
    (element: T | null) => {
      if (!element) return;
      const read = () => {
        const width = Math.floor(element.clientWidth / STEP) * STEP || spareWidth;
        const height = Math.floor(element.clientHeight / STEP) * STEP || spareHeight;
        setBox((old) => (old?.width === width && old.height === height ? old : { width, height }));
      };
      read();
      if (typeof ResizeObserver !== 'function') return;
      let timer: number | undefined;
      const observer = new ResizeObserver(() => {
        window.clearTimeout(timer);
        timer = window.setTimeout(read, CALM_MS);
      });
      observer.observe(element);
      return () => {
        window.clearTimeout(timer);
        observer.disconnect();
      };
    },
    [spareWidth, spareHeight],
  );
  return [ref, box] as const;
}
