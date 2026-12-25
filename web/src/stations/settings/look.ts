import { useSyncExternalStore } from 'react';
import type { ThemeMode } from '../../hooks/useOptics';

const WATCHED = ['data-theme', 'data-contrast', 'data-transparency'];

function watchRoot(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: WATCHED });
  return () => observer.disconnect();
}

const readRoot = () => WATCHED.map((name) => document.documentElement.getAttribute(name) ?? '').join('|');

/**
 * The look the window has now. Read from the root, because each useOptics() keeps a state of its own and a new
 * theme is not told to the others.
 */
export function useLook() {
  const [theme, contrast, transparency] = useSyncExternalStore(watchRoot, readRoot).split('|');
  return {
    theme: (theme === 'light' ? 'light' : 'dark') as ThemeMode,
    moreContrast: contrast === 'more',
    lessTransparency: transparency === 'reduced',
  };
}

const QUERY = '(prefers-reduced-motion: reduce)';
const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null);

function watchSystem(onChange: () => void): () => void {
  const list = query();
  list?.addEventListener?.('change', onChange);
  return () => list?.removeEventListener?.('change', onChange);
}

const readSystem = () => query()?.matches ?? false;

/** True while the system asks for reduced motion. It can change while the page is open. */
export const useSystemStill = (): boolean => useSyncExternalStore(watchSystem, readSystem);
