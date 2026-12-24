import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { useEngineMap } from '../../../data/engineMapStore';
import { useOptics } from '../../../hooks/useOptics';
import { useStation } from '../../../shell/useStation';
import { EngineWorkspacePanel } from '../workspaces/EngineWorkspacePanel';
import { MapEarth } from './MapEarth';
import { selectRunAction, showAllAction, useMapActions } from './mapActions';
import { askStop, findRun, useMap } from './mapStore';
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

  // Fleet opens on the tool that was picked here. Only a new pick counts: coming back must not undo a pick made in Fleet.
  const syncedTurn = useRef(map.turn);
  useEffect(() => {
    if (map.turn === syncedTurn.current) return;
    syncedTurn.current = map.turn;
    if (map.focused && tool) selectHarness(tool);
  }, [map.focused, map.turn, selectHarness, tool]);

  // An open stop question does not outlive the screen that shows it.
  useEffect(() => () => askStop(null), [workspace]);

  // Show all removes itself when pressed; the keyboard moves on to the picked tool.
  const canShowAll = map.focused || map.moved;
  const couldShowAll = useRef(canShowAll);
  useLayoutEffect(() => {
    if (couldShowAll.current && !canShowAll && document.activeElement === document.body) {
      document.querySelector<HTMLElement>('#harness-dock-list [aria-selected="true"]')?.focus({ preventScroll: true });
    }
    couldShowAll.current = canShowAll;
  }, [canShowAll]);

  return (
    <div className={styles.map} data-workspace={workspace || undefined} data-planet="earth" data-hud="on">
      <MapEarth workspace={workspace} reduced={optics.reducedMotion} />
      <p className="sr-only" role="status">
        {map.news}
      </p>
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
          <RunDetails now={now} />
          {canShowAll ? (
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
