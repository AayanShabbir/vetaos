let release: (() => void) | null = null;

export const firstPaintReady: Promise<void> = new Promise<void>((resolve) => {
  release = resolve;
});

/** Resolves once the mounted UI has painted at least one frame. */
export function markFirstPaint(): void {
  release?.();
  release = null;
}
