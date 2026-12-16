import { useEffect } from 'react';
import { DOMAIN_ORDER, ENGINE_TAB_ORDER } from '../data/shell';
import { useStation } from '../shell/useStation';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function useKeyboardShortcuts(): void {
  const {
    activeDomain,
    subView,
    spotlightOpen,
    athenaOpen,
    commandPaletteOpen,
    selectStation,
    selectEngineTab,
    toggleSpotlight,
    closeSpotlight,
    toggleAthena,
    closeAthena,
    toggleCommandPalette,
    closeCommandPalette,
    leaveWorkspaceToEarth,
    leaveStation,
    leaveEngine,
  } = useStation();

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

      // Cmd/Ctrl+K -> toggle Command Palette
      if (mod && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault();
        toggleCommandPalette();
        return;
      }

      // Cmd/Ctrl+1..7 -> switch station
      if (mod && event.key >= '1' && event.key <= '7') {
        const idx = Number(event.key) - 1;
        const targetStation = DOMAIN_ORDER[idx];
        if (targetStation) {
          event.preventDefault();
          selectStation(targetStation);
          return;
        }
      }

      // Escape layered priority: Command Palette -> Spotlight -> Veta -> leave Engine
      if (event.key === 'Escape') {
        if (commandPaletteOpen) {
          event.preventDefault();
          closeCommandPalette();
          return;
        }
        if (spotlightOpen) {
          event.preventDefault();
          closeSpotlight();
          return;
        }
        if (athenaOpen) {
          event.preventDefault();
          closeAthena();
          return;
        }
        if (activeDomain === 'engine' && subView === 'workspace') {
          event.preventDefault();
          leaveWorkspaceToEarth();
          return;
        }
        if (activeDomain === 'engine') {
          event.preventDefault();
          leaveEngine();
          return;
        }
        if (
          activeDomain === 'school' ||
          activeDomain === 'fitness' ||
          activeDomain === 'money' ||
          activeDomain === 'knowledge' ||
          activeDomain === 'settings'
        ) {
          event.preventDefault();
          leaveStation();
        }
        return;
      }

      // Bare 1..5 and 6 -> switch Engine tabs when not typing and palette closed
      if (
        !mod &&
        !event.altKey &&
        !isTypingTarget(event.target) &&
        !commandPaletteOpen &&
        !spotlightOpen
      ) {
        if (event.key >= '1' && event.key <= '6') {
          const idx = Math.min(Number(event.key) - 1, ENGINE_TAB_ORDER.length - 1);
          const targetTab = ENGINE_TAB_ORDER[idx];
          if (targetTab) {
            event.preventDefault();
            if (activeDomain !== 'engine') {
              selectStation('engine', { subTab: targetTab });
            } else {
              selectEngineTab(targetTab);
            }
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeDomain,
    subView,
    spotlightOpen,
    athenaOpen,
    commandPaletteOpen,
    selectStation,
    selectEngineTab,
    toggleSpotlight,
    closeSpotlight,
    toggleAthena,
    closeAthena,
    toggleCommandPalette,
    closeCommandPalette,
    leaveWorkspaceToEarth,
    leaveStation,
    leaveEngine,
  ]);
}
