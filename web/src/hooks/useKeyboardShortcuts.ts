import { useEffect, useLayoutEffect, useRef } from 'react';
import { pressAction } from '../actions/namedActions';
import { DOMAIN_ORDER, ENGINE_TAB_ORDER, STATIONS } from '../data/shell';
import { escapeInside, getMode, setMode } from '../shell/command/mode';
import { useStation } from '../shell/useStation';
import { toggleMute } from '../sound';

/** Single keys that press a named action. `.` is kept for the radial menu and does nothing yet. */
const SINGLE_KEYS: Record<string, string> = {
  ':': 'shell.command',
  '?': 'shell.keys',
  n: 'needs.next',
};

/** Where a single key belongs to someone else: a field, or a dialog that has the focus, the Veta drawer too. */
function isTaken(event: KeyboardEvent): boolean {
  const target = event.composedPath()[0] ?? event.target;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], dialog, [role="dialog"], [aria-modal="true"]',
    ),
  );
}

export function useKeyboardShortcuts(): void {
  const station = useStation();
  const now = useRef(station);
  useEffect(() => {
    now.current = station;
  });

  const {
    activeDomain,
    subView,
    onVeta,
    spotlightOpen,
    athenaOpen,
    commandPaletteOpen,
    selectStation,
    selectEngineTab,
    toggleSpotlight,
    toggleAthena,
    closeAthena,
    toggleCommandPalette,
    closeCommandPalette,
    leaveWorkspaceToMap,
    leaveStation,
    leaveEngine,
    leaveVeta,
  } = station;
  const answer = useRef<(event: KeyboardEvent) => void>(() => undefined);

  // The palette, Ask Veta and the drawer lie over every panel, and panels take Escape in the capture phase.
  // This one listener is there before any panel's own (a layout effect), so the top layer hears it first.
  useLayoutEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      const layer = now.current;
      // The drawer stands beside the page. It is the top layer only while the owner is in it.
      const inDrawer = layer.athenaOpen && document.activeElement?.closest('#veta-ai-drawer');
      if (!layer.commandPaletteOpen && !layer.spotlightOpen && !inDrawer) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (layer.commandPaletteOpen) {
        if (!escapeInside()) layer.closeCommandPalette();
      } else if (layer.spotlightOpen) layer.closeSpotlight();
      else layer.closeAthena();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, []);

  // The screen below Veta is alive, and so are its key listeners on the window and the document. No key press may
  // reach a screen that nobody sees, so the shell answers here and the event ends. Typing and pressing a button are
  // the browser's own work and go on. The release of a key passes: it can end something that was held down.
  useLayoutEffect(() => {
    const onCovered = (event: KeyboardEvent) => {
      const layer = now.current;
      if (!layer.onVeta || !layer.hasScreen || layer.commandPaletteOpen || layer.spotlightOpen) return;
      answer.current(event);
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onCovered, true);
    return () => window.removeEventListener('keydown', onCovered, true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;

      // Cmd/Ctrl+Space -> toggle Spotlight
      if (mod && event.code === 'Space') {
        event.preventDefault();
        toggleSpotlight();
        return;
      }

      // Cmd/Ctrl+J -> toggle Veta drawer
      if (mod && (event.key === 'j' || event.key === 'J')) {
        event.preventDefault();
        toggleAthena();
        return;
      }

      // Cmd/Ctrl+K -> toggle the search. Over the command line or the keys it changes to the search.
      if (mod && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        if (commandPaletteOpen && getMode() !== 'search') setMode('search');
        else toggleCommandPalette();
        return;
      }

      // Cmd/Ctrl+1..7 -> switch station
      if (mod && event.key >= '1' && event.key <= '7') {
        const idx = Number(event.key) - 1;
        const targetStation = DOMAIN_ORDER[idx];
        if (targetStation) {
          event.preventDefault();
          if (commandPaletteOpen) closeCommandPalette();
          selectStation(targetStation);
          return;
        }
      }

      // Escape, once no panel took it: Veta -> leave the /veta page, Engine or the station
      if (event.key === 'Escape') {
        if (event.defaultPrevented || event.isComposing) return;
        if (athenaOpen) {
          event.preventDefault();
          closeAthena();
          return;
        }
        if (onVeta) {
          event.preventDefault();
          leaveVeta();
          return;
        }
        if (activeDomain === 'engine' && subView === 'workspace') {
          event.preventDefault();
          leaveWorkspaceToMap();
          return;
        }
        if (activeDomain === 'engine') {
          event.preventDefault();
          leaveEngine();
          return;
        }
        if (activeDomain !== 'life') {
          event.preventDefault();
          leaveStation();
        }
        return;
      }

      // Single keys: never while typing, under an open layer, or from a key that is held down.
      if (mod || event.altKey || event.isComposing || event.defaultPrevented || event.repeat) return;
      if (commandPaletteOpen || spotlightOpen || isTaken(event)) return;

      if (event.key === 'm') {
        event.preventDefault();
        toggleMute();
        return;
      }

      // Bare 1..9 -> the Engine tab with that place, if there is one
      if (/^[1-9]$/.test(event.key)) {
        const targetTab = ENGINE_TAB_ORDER[Number(event.key) - 1];
        if (!targetTab) return;
        event.preventDefault();
        if (activeDomain !== 'engine') {
          selectStation('engine', { subTab: targetTab });
        } else {
          selectEngineTab(targetTab);
        }
        return;
      }

      // b and i -> Brief and Inbox, the two stations without a number
      const lettered = STATIONS.find((item) => item.shortcut === event.key);
      if (lettered) {
        event.preventDefault();
        selectStation(lettered.id);
        return;
      }

      const action = Object.hasOwn(SINGLE_KEYS, event.key) ? SINGLE_KEYS[event.key] : undefined;
      if (action && pressAction(action).ok) event.preventDefault();
    };

    answer.current = onKeyDown;
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeDomain,
    subView,
    onVeta,
    spotlightOpen,
    athenaOpen,
    commandPaletteOpen,
    selectStation,
    selectEngineTab,
    toggleSpotlight,
    toggleAthena,
    closeAthena,
    toggleCommandPalette,
    closeCommandPalette,
    leaveWorkspaceToMap,
    leaveStation,
    leaveEngine,
    leaveVeta,
  ]);
}
