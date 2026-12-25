const GIVE_UP_MS = 10_000;

const findHeading = () =>
  [...document.querySelectorAll('h1')].find((heading) => heading.checkVisibility?.() ?? true) ?? null;

function focusOn(heading: HTMLElement): void {
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

/**
 * Puts focus on the page heading. A screen that is still loading has none yet: then it waits for it,
 * and stops waiting as soon as the owner has put focus somewhere else.
 */
export function focusPageHeading(): void {
  const heading = findHeading();
  if (heading) {
    focusOn(heading);
    return;
  }
  const watcher = new MutationObserver(() => {
    const moved = document.activeElement && document.activeElement !== document.body;
    const late = moved ? null : findHeading();
    if (!moved && !late) return;
    stop();
    if (late) focusOn(late);
  });
  const timer = window.setTimeout(stop, GIVE_UP_MS);
  function stop() {
    watcher.disconnect();
    window.clearTimeout(timer);
  }
  watcher.observe(document.body, { childList: true, subtree: true });
}
