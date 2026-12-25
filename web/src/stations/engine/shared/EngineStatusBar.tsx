import { useEffect, useState } from 'react';
import { PLAN_SAMPLE } from '../../../data/enginePlan';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { useLedger } from '../../../ledger/ledgerStore';
import { formatLedgerFooter } from '../../../shell/ledgerStatusLine';
import { useStation } from '../../../shell/useStation';
import styles from './EngineStatusBar.module.css';

/** The same status line on top of every Engine tab: which workspace, how much is in it, and the ledger. */
export function EngineStatusBar() {
  const { activeWorkspace } = useEngine();
  const { activeEngineTab, selectEngineTab } = useStation();
  const { ledgerReadStatus, ledgerResult, refreshLedger } = useLedger();
  // The ledger's age is part of the line, so it has to keep counting.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const tasks = activeWorkspace
    ? DEMO_SNAPSHOT.tasks.filter((task) => task.workspace_id === activeWorkspace.workspace_id)
    : [];
  const running = tasks.filter((task) => task.status === 'in-progress').length;
  const done = tasks.filter((task) => task.status === 'done').length;
  // Plan counts its own steps, not the pipeline's tasks, so the bar says which it is counting.
  const planDone = PLAN_SAMPLE.tasks.filter((task) => task.status === 'complete').length;
  const onPlan = activeEngineTab === 'plan';

  return (
    <footer className={styles.bar} aria-label="Workspace status" data-testid="engine-workspace-bar">
      <button type="button" className={styles.item} onClick={() => selectEngineTab('pipelines')}>
        <span className={styles.label}>Pipeline</span>
        <span className={styles.value}>{activeWorkspace ? activeWorkspace.name || activeWorkspace.workspace_id : 'None'}</span>
      </button>
      <span className={styles.item}>
        <span className={styles.label}>{onPlan ? 'Plan steps' : 'Pipeline tasks'}</span>
        <span className={styles.value}>
          {onPlan
            ? `${PLAN_SAMPLE.project.name} · ${planDone} of ${PLAN_SAMPLE.tasks.length} done`
            : <>{done} of {tasks.length} done · <span className={running ? styles.running : undefined}>{running} running</span></>}
        </span>
      </span>
      <button type="button" className={`${styles.item} ${styles.end}`} onClick={() => void refreshLedger()}>
        <span className={styles.label}>Ledger</span>
        <span className={`${styles.value} ${styles.ledger}`} data-state={ledgerReadStatus}>
          {formatLedgerFooter(ledgerReadStatus, ledgerResult, now)}
        </span>
      </button>
    </footer>
  );
}
