import { useEffect, useState } from 'react';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { useLedger } from '../../../ledger/ledgerStore';
import { formatLedgerFooter } from '../../../shell/ledgerStatusLine';
import { useStation } from '../../../shell/useStation';
import styles from './EngineStatusBar.module.css';

/** The same bottom bar on every Engine tab: which workspace, how much is in it, and the ledger. */
export function EngineStatusBar() {
  const { activeWorkspace } = useEngine();
  const { selectEngineTab } = useStation();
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

  return (
    <footer className={styles.bar} aria-label="Workspace status" data-testid="engine-workspace-bar">
      <button type="button" className={styles.item} onClick={() => selectEngineTab('pipelines')}>
        <span className={styles.label}>Workspace</span>
        {activeWorkspace ? activeWorkspace.name || activeWorkspace.workspace_id : 'None'}
      </button>
      <span className={styles.item}>
        <span className={styles.label}>Tasks</span>
        {`${done} of ${tasks.length} done · ${running} running`}
      </span>
      <button type="button" className={`${styles.item} ${styles.end}`} onClick={() => void refreshLedger()}>
        <span className={styles.label}>Ledger</span>
        {formatLedgerFooter(ledgerReadStatus, ledgerResult, now)}
      </button>
    </footer>
  );
}
