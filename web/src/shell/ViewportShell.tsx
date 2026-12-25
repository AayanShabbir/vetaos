import { useEffect, useState } from 'react';
import { hasPanes } from '../data/shell';
import { useHeadingFocus, useSpotlightReturn } from '../hooks/useHeadingFocus';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useOptics } from '../hooks/useOptics';
import { useScreenFocus } from '../hooks/useScreenFocus';
import { useVetaPage } from '../hooks/useVetaPage';
import { useMotionLevel } from '../motion';
import { useSound } from '../sound';
import { AthenaDrawer } from './AthenaDrawer';
import { CommandPalette } from './CommandPalette';
import { EngineChrome } from './EngineChrome';
import { Spotlight } from './Spotlight';
import { StationSwitcher } from './StationSwitcher';
import { useStation } from './useStation';
import { VetaPage } from './veta/VetaPage';
import type { RenderVetaAvatar } from './veta/VetaPanel';
import styles from './ViewportShell.module.css';

const NOTICE_MS = 3000;

/** The `m` key and the command line change sound and motion without a button, so the change is said in words. */
function DeviceNotice() {
  const { muted } = useSound();
  const level = useMotionLevel();
  const [seen, setSeen] = useState({ muted, level });
  const [notice, setNotice] = useState<string | null>(null);
  if (seen.muted !== muted || seen.level !== level) {
    setSeen({ muted, level });
    if (seen.level !== level) setNotice(`Motion is ${level} now.`);
    else setNotice(muted ? 'Sound is off. The m key turns it on.' : 'Sound is on. The m key turns it off.');
  }

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <p id="device-notice" className={styles.deviceNotice} role="status" hidden={!notice}>
      {notice}
    </p>
  );
}

/** The frame of the app. Its ground is one plain colour: no picture and no scene lies behind the stations. */
export function ViewportShell({
  renderAvatar,
}: {
  /** Veta's body, for the drawer and for the /veta page. Only one of the two is ever mounted. */
  renderAvatar?: RenderVetaAvatar;
}) {
  useOptics();
  useVetaPage();
  useKeyboardShortcuts();
  const { activeDomain, activeSubTabs, activeTab, commandPaletteOpen, hasScreen, onVeta, spotlightOpen, subView } = useStation();
  useScreenFocus(onVeta);
  // A section of a station can have its own heading, so a change of section is a change of place too.
  const section = hasPanes(activeDomain) ? activeSubTabs[activeDomain] : subView;
  useHeadingFocus(onVeta ? 'veta' : `${activeTab} ${section ?? ''}`, commandPaletteOpen);
  useSpotlightReturn(spotlightOpen);

  return (
    <div
      id="v4-viewport-shell"
      className={`v4-viewport-shell veta-shell-active ${styles.viewportShell}`}
      data-active-tab={onVeta ? 'veta' : activeTab}
      data-domain={onVeta ? 'veta' : activeDomain}
    >
      <main id="v4-stage-viewport" className={`v4-stage-viewport ${styles.stageViewport}`}>
        {hasScreen ? <StationSwitcher covered={onVeta} /> : null}
        {onVeta ? <VetaPage renderAvatar={renderAvatar} /> : null}
      </main>
      <EngineChrome />
      <Spotlight />
      {onVeta ? null : <AthenaDrawer renderAvatar={renderAvatar} />}
      <CommandPalette />
      <DeviceNotice />
    </div>
  );
}
