let release: (() => void) | null = null;

export const firstPaintReady: Promise<void> = new Promise<void>((resolve) => {
  release = resolve;
});

function markFirstPaint(): void {
  const done = release;
  release = null;
  done?.();
}

let armed = false;

/**
 * Resolves after the browser reports a first paint, or after the next painted
 * frame in engines without paint timing. Call once from a mounted effect.
 */
export function armFirstPaint(): void {
  if (armed) return;
  armed = true;

  const PaintObserver = typeof PerformanceObserver === 'function' ? PerformanceObserver : null;
  const supportsPaint = Boolean(
    PaintObserver &&
      (!PaintObserver.supportedEntryTypes || PaintObserver.supportedEntryTypes.includes('paint')),
  );
  if (PaintObserver && supportsPaint) {
    try {
      const observer = new PaintObserver((list) => {
        if (
          list
            .getEntries()
            .some((entry) => entry.name === 'first-paint' || entry.name === 'first-contentful-paint')
        ) {
          observer.disconnect();
          markFirstPaint();
        }
      });
      observer.observe({ type: 'paint', buffered: true });
      return;
    } catch {
      // Engines without paint-entry timing fall back to post-commit frames.
    }
  }

  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;
  if (!raf) {
    markFirstPaint();
    return;
  }
  raf(() => raf(() => markFirstPaint()));
}
