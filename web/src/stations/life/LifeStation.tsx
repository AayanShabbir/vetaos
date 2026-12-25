import { useEffect, useRef, useState } from 'react';
import { type LifePaneId } from '../../data/life';
import { useStation } from '../../shell';
import { CamerasLifeMount } from './cameras';
import { ClippingLifeMount } from './clipping';
import { LifeListHeader, useLifeActions } from './LifeChrome';
import { LifeGoals } from './LifeGoalsPane';
import { LifeHome } from './LifeHome';
import { LifeWeek } from './LifeWeekPane';
import { getLifeSelection, selectLife } from './lifeSelection';
import { WorkshopLiveMount } from './workshop';
import styles from './LifeStation.module.css';

function normalizePane(raw: string | undefined): LifePaneId {
  if (raw === 'week' || raw === 'goals') return raw;
  return 'today';
}

const PANES = { today: LifeHome, week: LifeWeek, goals: LifeGoals };

export function LifeStation() {
  const { activeSubTabs } = useStation();
  const activePane = normalizePane(activeSubTabs.life);
  const actions = useLifeActions();
  const paneRef = useRef<LifePaneId | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    let id: number | undefined;
    // The screen shows minutes, so nothing is drawn again until the minute turns.
    const read = () =>
      setNow((last) => {
        const next = new Date();
        return next.toDateString() === last.toDateString() &&
          next.getHours() === last.getHours() &&
          next.getMinutes() === last.getMinutes()
          ? last
          : next;
      });
    // Nobody reads a hidden tab, so its clock stands still and is set again on return.
    const run = () => {
      window.clearInterval(id);
      if (document.hidden) return;
      read();
      id = window.setInterval(read, 1000);
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      document.removeEventListener('visibilitychange', run);
      window.clearInterval(id);
    };
  }, []);

  // Direct load and Back/Forward move the pane; the chosen tab follows it. On return, a chosen item is kept.
  useEffect(() => {
    const changed = paneRef.current !== null && paneRef.current !== activePane;
    paneRef.current = activePane;
    if (changed || getLifeSelection().startsWith('life-tab-')) selectLife(`life-tab-${activePane}`);
  }, [activePane]);

  const Pane = PANES[activePane];
  return (
    <div className={styles.deck}>
      <LifeListHeader actions={actions}>
        <div className={styles.tools}>
          <WorkshopLiveMount />
          <ClippingLifeMount />
          <CamerasLifeMount />
        </div>
      </LifeListHeader>
      <Pane now={now} actions={actions} />
    </div>
  );
}
