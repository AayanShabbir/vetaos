import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { registerActions } from '../actions/namedActions';
import { useStation } from '../shell/useStation';

const PATH = '/veta';

/** The /veta page: Veta over the whole station area. It has no station of its own, so its way back lives here. */
export function useVetaPage(): { onVeta: boolean; leaveVeta: () => void } {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { athenaOpen, closeAthena, commandPaletteOpen } = useStation();
  const onVeta = pathname.replace(/\/+$/, '') === PATH;

  const here = pathname + search;
  const [back, setBack] = useState('/life');
  if (!onVeta && back !== here) setBack(here);

  useEffect(
    () =>
      registerActions([
        {
          name: 'veta.page',
          label: () => 'Open Veta on the whole screen',
          blocked: () => (onVeta ? 'Veta is already on the whole screen.' : null),
          outside: false,
          run: () => void navigate(PATH),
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

  return useMemo(() => ({ onVeta, leaveVeta: () => void navigate(back) }), [back, navigate, onVeta]);
}
