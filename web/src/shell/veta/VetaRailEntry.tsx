import { ActionButton } from '../../actions/ActionButton';
import type { NamedAction } from '../../actions/namedActions';
import chrome from '../EngineChrome.module.css';
import { useStation } from '../useStation';

/** Veta is a place, but no station: she has no tabs and no data of her own. */
export const VETA_PLACE = { id: 'veta', label: 'Veta' } as const;

/** Pressed by its name, so the run in hooks/useVetaPage.ts answers here, in the command line and for Veta. */
const OPEN: NamedAction = { name: 'veta.page', label: () => 'Open Veta on the whole screen', run: () => undefined };

/** Her entry in the rail, after the stations. */
export function VetaRailEntry() {
  const { onVeta } = useStation();
  return (
    <ActionButton
      id="domain-btn-veta"
      className={`dock-tab ${onVeta ? `is-active ${chrome.dockTabActive}` : ''} ${chrome.dockTab}`}
      data-testid="dock-veta"
      data-label={VETA_PLACE.label}
      aria-label={VETA_PLACE.label}
      aria-current={onVeta ? 'page' : 'false'}
      title={VETA_PLACE.label}
      action={OPEN}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M10 4 12 9l5 2-5 2-2 5-2-5-5-2 5-2zM18 15l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z" />
      </svg>
      <span className="sr-only">{VETA_PLACE.label}</span>
    </ActionButton>
  );
}
