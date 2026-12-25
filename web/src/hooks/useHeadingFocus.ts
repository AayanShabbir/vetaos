import { useEffect, useLayoutEffect, useRef } from 'react';

function focusHeading(): void {
  const heading = [...document.querySelectorAll('h1')].find((item) => !item.closest('[inert], [hidden], dialog'));
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

const isLost = (now: Element | null) => !now || now === document.body;

/**
 * A new screen takes the focused element of the old one away, and the browser then drops the focus on <body>.
 * This puts it on the heading of the new screen. A focus that somebody already placed is left alone, and where
 * nothing ever had the focus, there is none to save. `covered` is true while the command line lies over the page:
 * it gives the focus back when it closes, but whatever opened it can be gone by then.
 */
export function useHeadingFocus(place: string, covered: boolean): void {
  const shown = useRef({ place, covered });
  const hadFocus = useRef(false);
  useEffect(() => {
    const onFocus = () => {
      hadFocus.current = true;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);
  useEffect(() => {
    if (shown.current.place === place && shown.current.covered === covered) return;
    shown.current = { place, covered };
    if (!covered && hadFocus.current && isLost(document.activeElement)) focusHeading();
  }, [place, covered]);
}

/** Ask Veta takes the focus when it opens. When it closes, the focus goes back to where it came from. */
export function useSpotlightReturn(open: boolean): void {
  useLayoutEffect(() => {
    if (!open) return;
    // Spotlight takes the focus after this, so here it is still on the opener.
    const opener = document.activeElement;
    return () => {
      const now = document.activeElement;
      if (!isLost(now) && !now?.closest('#veta-spotlight')) return;
      if (opener instanceof HTMLElement && !isLost(opener) && opener.isConnected && !opener.closest('[inert], [hidden]')) {
        opener.focus({ preventScroll: true });
      } else focusHeading();
    };
  }, [open]);
}
