import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pressAction } from '../../../actions/namedActions';
import { Btn, Count, Panel, Segments } from '../../../components/kit/kit';
import { useEngineMap } from '../../../data/engineMapStore';
import { HARNESS_SPECS } from '../../../data/harnesses';
import { useOptics } from '../../../hooks/useOptics';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import { EngineWorkspacePanel } from '../workspaces/EngineWorkspacePanel';
import { MapEarth } from './MapEarth';
import { selectRunAction, showAllAction, useMapActions } from './mapActions';
import { askStop, findRun, MAP_TOOLS, useMap } from './mapStore';
import { RunDetails } from './parts/RunDetails';
import { ToolList } from './parts/ToolList';
import styles from './EngineMapView.module.css';

export function EngineMapView() {
  const { subView } = useStation();
  const { selectHarness } = useEngineMap();
  const { optics, setTilt } = useOptics();
  const map = useMap();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const hideDetails = useCallback(() => {
    setDetailsOpen(false);
    askStop(null);
    document.querySelector<HTMLElement>('#harness-dock-list [aria-selected="true"]')?.focus({ preventScroll: true });
  }, []);
  const actions = useMapActions(setTilt, hideDetails);
  const [now, setNow] = useState(() => Date.now());
  const workspace = subView === 'workspace';
  const tool = findRun(map, map.selectedRunId)?.tool;
  const needs = map.runs.filter((run) => run.state === 'needs');
  const working = map.runs.filter((run) => run.state === 'working').length;
  // A stop question asked from outside the tab still has to be seen.
  const open = detailsOpen || map.confirmStop !== null;

  // A new pick opens the details.
  const [seenTurn, setSeenTurn] = useState(map.turn);
  if (map.turn !== seenTurn) {
    setSeenTurn(map.turn);
    if (map.focused) setDetailsOpen(true);
  }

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

  // Under 1600 px the details lie over the planet, so Escape puts them away before it leaves Engine.
  useEffect(() => {
    if (workspace || !open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || window.innerWidth >= 1600) return;
      event.preventDefault();
      event.stopPropagation();
      hideDetails();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <EnginePageHeading
        title="Map"
        facts={
          <>
            {`${working} working · ${MAP_TOOLS.length} of ${HARNESS_SPECS.length} harnesses have runs · `}
            <span>Example data</span>
          </>
        }
        sources={[
          {
            id: 'map',
            name: 'Map runs',
            tone: 'idle',
            state: 'Sample',
            detail:
              'A fixed sample; nothing is read from a live source. A pin is the maker’s public head office, not where the model runs.',
          },
        ]}
        actions={
          workspace ? null : (
            <>
              <Segments
                ariaLabel="Glass"
                value={optics.tilt === '3d' ? 'angled' : 'flat'}
                onSelect={(look) => pressAction(actions.setGlass.name, look)}
                options={(['flat', 'angled'] as const).map((look) => ({
                  value: look,
                  label: look === 'flat' ? 'Flat' : 'Angled',
                  attrs: { 'data-action': actions.setGlass.name, 'data-action-arg': look },
                }))}
              />
              {needs[0] ? (
                <Btn action={selectRunAction} arg={needs[0].id}>
                  Needs you <Count>{needs.length}</Count>
                </Btn>
              ) : null}
            </>
          )
        }
      />
      <div className={styles.map} data-workspace={workspace || undefined}>
        <p className="sr-only" role="status">
          {map.news}
        </p>
        {workspace ? null : <ToolList openWorkspace={actions.openWorkspace} now={now} />}
        <Panel
          className={styles.work}
          bodyClassName={styles.earth}
          aria-label="Earth"
          data-planet="earth"
          data-hud="on"
        >
          <MapEarth workspace={workspace} details={open} reduced={optics.reducedMotion} />
          {canShowAll && !workspace ? (
            <Btn action={showAllAction} className={styles.showAll}>
              Show all
            </Btn>
          ) : null}
        </Panel>
        {workspace ? (
          <div className={styles.workspace}>
            <EngineWorkspacePanel />
          </div>
        ) : (
          <RunDetails now={now} open={open} close={actions.closeDetails} />
        )}
      </div>
    </>
  );
}
