import { useEffect, useLayoutEffect, useRef } from 'react';

/** Veta's page covers a screen that stays alive. When she leaves, the focus goes back to where it was on that screen. */
export function useScreenFocus(covered: boolean): void {
  const last = useRef<HTMLElement | null>(null);
  const isCovered = useRef(covered);

  useEffect(() => {
    const onFocus = ({ target }: FocusEvent) => {
      if (isCovered.current || !(target instanceof HTMLElement) || target.closest('dialog, #veta-spotlight')) return;
      last.current = target;
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, []);

  useLayoutEffect(() => {
    const wasCovered = isCovered.current;
    isCovered.current = covered;
    if (covered || !wasCovered) return;
    const now = document.activeElement;
    const back = last.current;
    if ((now && now !== document.body) || !back?.isConnected || back.closest('[inert], [hidden]')) return;
    back.focus({ preventScroll: true });
  }, [covered]);
}
