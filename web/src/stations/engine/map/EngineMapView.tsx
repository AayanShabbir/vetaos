import { useEffect, useState } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { useEngineMap } from '../../../data/engineMapStore';
import { useOptics } from '../../../hooks/useOptics';
import { useStation } from '../../../shell/useStation';
import { EngineWorkspacePanel } from '../workspaces/EngineWorkspacePanel';
import { MapEarth } from './MapEarth';
import { selectRunAction, showAllAction, useMapActions } from './mapActions';
import { findRun, useMap } from './mapStore';
import { DayStrip } from './parts/DayStrip';
import { RunDetails } from './parts/RunDetails';
import { ToolList } from './parts/ToolList';
import styles from './EngineMapView.module.css';

export function EngineMapView() {
  const { subView } = useStation();
  const { selectHarness } = useEngineMap();
  const { optics, setTilt } = useOptics();
  const map = useMap();
  const actions = useMapActions(setTilt);
  const [now, setNow] = useState(() => Date.now());
  const workspace = subView === 'workspace';
  const tool = findRun(map, map.selectedRunId)?.tool;
  const needs = map.runs.filter((run) => run.state === 'needs');
  const working = map.runs.filter((run) => run.state === 'working').length;
  const angled = optics.tilt === '3d';

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Fleet opens on the tool that was picked here.
  useEffect(() => {
    if (map.focused && tool) selectHarness(tool);
  }, [map.focused, selectHarness, tool]);

  return (
    <div className={styles.map} data-planet="earth" data-hud="on">
      <MapEarth workspace={workspace} reduced={optics.reducedMotion} />
      {workspace ? (
        <div className={styles.workspace}>
          <EngineWorkspacePanel />
        </div>
      ) : (
        <>
          <header className={styles.top}>
            <h1>Map</h1>
            <span className={styles.quiet}>{`${working} working`}</span>
            <span className={styles.example}>Example data</span>
            <span className={styles.spacer} />
            <span className={styles.choice} role="group" aria-label="Glass">
              <ActionButton action={actions.setGlass} arg="flat" aria-pressed={!angled}>
                Flat
              </ActionButton>
              <ActionButton action={actions.setGlass} arg="angled" aria-pressed={angled}>
                Angled
              </ActionButton>
            </span>
            {needs[0] ? (
              <ActionButton action={selectRunAction} arg={needs[0].id} className={styles.needs}>
                Needs you
                <b>{needs.length}</b>
              </ActionButton>
            ) : (
              <span className={styles.quiet}>Nothing needs you</span>
            )}
          </header>
          <ToolList openWorkspace={actions.openWorkspace} />
          <RunDetails now={now} openRun={actions.openRun} />
          {map.focused ? (
            <ActionButton action={showAllAction} className={`${styles.button} ${styles.showAll}`}>
              Show all
            </ActionButton>
          ) : null}
          <DayStrip now={now} />
        </>
      )}
    </div>
  );
}
