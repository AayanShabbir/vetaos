import { useEffect, useRef, useState } from 'react';
import { type LifePaneId } from '../../data/life';
import { useStation } from '../../shell';
import { planetGlass, planetStripGlass } from '../../shell/PlanetAnchorLayer';
import { LifeListHeader, onLifeListKey } from './LifeChrome';
import { LifeGoalsList } from './LifeGoalsPane';
import { LifeInspector } from './LifeInspector';
import { getLifeSelection, selectLife, useLifeSelection } from './lifeSelection';
import { LifeTodayList, LifeTodayStrip } from './LifeTodayPane';
import { LifeWeekList } from './LifeWeekPane';
import { CamerasLifeMount } from './cameras';
import { ClippingLifeMount } from './clipping';
import { WorkshopLiveMount } from './workshop';
import styles from './LifeStation.module.css';

function normalizePane(raw: string | undefined): LifePaneId {
  if (raw === 'week' || raw === 'goals') return raw;
  return 'today';
}

export function LifeStation() {
  const { activeSubTabs } = useStation();
  const { selectedId } = useLifeSelection();
  const activePane = normalizePane(activeSubTabs.life);
  const paneRef = useRef<LifePaneId | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Direct load and Back/Forward move the pane; the tab anchor follows it. On return, an item selection is kept.
  useEffect(() => {
    const changed = paneRef.current !== null && paneRef.current !== activePane;
    paneRef.current = activePane;
    if (changed || getLifeSelection().startsWith('life-tab-')) selectLife(`life-tab-${activePane}`);
  }, [activePane]);

  useEffect(() => {
    const sync = (el: HTMLElement) => {
      el.dataset.scrollFade = el.scrollHeight - el.clientHeight - el.scrollTop > 2 ? 'true' : 'false';
    };
    const targets = [
      document.getElementById('life-inspector'),
      document.getElementById('life-strip'),
      document.querySelector<HTMLElement>('#life-list [data-life-pane]'),
    ].filter((el): el is HTMLElement => el !== null);
    const cleanups: Array<() => void> = [];
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => targets.forEach(sync)) : null;
    for (const el of targets) {
      sync(el);
      const onScroll = () => sync(el);
      el.addEventListener('scroll', onScroll, { passive: true });
      ro?.observe(el);
      cleanups.push(() => el.removeEventListener('scroll', onScroll));
    }
    return () => {
      ro?.disconnect();
      for (const fn of cleanups) fn();
    };
  }, [activePane]);

  return (
    <>
      <aside
        id="life-list"
        className={`${planetGlass} ${styles.lifeList}`}
        data-life-pane={activePane}
        role="listbox"
        aria-label="Life"
        onKeyDown={onLifeListKey}
      >
        <LifeListHeader />
        {activePane === 'today' ? <LifeTodayList now={now} /> : null}
        {activePane === 'week' ? <LifeWeekList now={now} /> : null}
        {activePane === 'goals' ? <LifeGoalsList now={now} /> : null}
      </aside>
      <aside id="life-inspector" tabIndex={0} aria-label="Life inspector" className={`${planetGlass} ${styles.lifeInspector} ${selectedId === 'life-tab-today' ? styles.lifeTodayInspector : ''}`}>
        <LifeInspector now={now} pane={activePane} />
      </aside>
      {activePane === 'today' ? (
        <div id="life-strip" tabIndex={0} role="region" aria-label="Activity and stocks" className={`${planetStripGlass} ${styles.lifeStrip}`}>
          <LifeTodayStrip />
        </div>
      ) : null}
      <ClippingLifeMount />
      <WorkshopLiveMount />
      <CamerasLifeMount />
    </>
  );
}
