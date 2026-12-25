import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { registerActions } from '../actions/namedActions';
import { useStation, VETA_PATH } from '../shell/useStation';

/**
 * A window over the whole app would stay on top of Veta, and her keys would not reach it. A window inside its own
 * station, such as the Workshop with its camera, is covered together with that station. A native dialog never is.
 */
const isWindowOpen = () =>
  [...document.querySelectorAll('[aria-modal="true"], [role="dialog"]:not(#veta-ai-drawer, [hidden])')].some(
    (open) => open instanceof HTMLDialogElement || !open.closest('[data-v4-panel]'),
  );

/** The way to /veta by name, and the focus on arrival. Where it leads back to is in useStation. */
export function useVetaPage(): void {
  const navigate = useNavigate();
  const { athenaOpen, closeAthena, commandPaletteOpen, onVeta } = useStation();

  useEffect(
    () =>
      registerActions([
        {
          name: 'veta.page',
          label: () => 'Open Veta on the whole screen',
          blocked: () =>
            onVeta
              ? 'Veta is already on the whole screen.'
              : isWindowOpen()
                ? 'Close the open window first.'
                : null,
          outside: false,
          run: () => void navigate(VETA_PATH),
        },
      ]),
    [navigate, onVeta],
  );

  // The cold start places the first focus. After that, arriving here means that the owner wants to type.
  const arrived = useRef(onVeta);
  useEffect(() => {
    if (!onVeta) {
      arrived.current = false;
      return;
    }
    // The drawer is not on this page: whatever asked for it gets the input of the page.
    if (athenaOpen) closeAthena();
    else if (arrived.current || commandPaletteOpen) return;
    arrived.current = true;
    document.getElementById('veta-page-input')?.focus({ preventScroll: true });
  }, [athenaOpen, closeAthena, commandPaletteOpen, onVeta]);
}
