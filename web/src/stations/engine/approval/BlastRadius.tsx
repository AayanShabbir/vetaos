import { Panel, type Source } from '../../../components/deck';
import type { SavantTask } from '../../../data/savant';
import { isTestFile } from '../github/pullStatus';
import type { Evidence } from './evidence';
import styles from './BlastRadius.module.css';

/** Each file's share of the changed lines, so the big part of a change shows at a glance. */
function shares(files: Evidence['files']) {
  const churn = files.map((file) => file.additions + file.deletions);
  const total = churn.reduce((sum, value) => sum + value, 0) || 1;
  return files.map((file, index) => ({ path: file.path, share: churn[index]! / total }));
}

/** How far the change reaches: its files, the files that use them, and the tasks that wait for a yes. */
export function BlastRadius({
  evidence,
  waiting,
  open,
  source,
}: {
  evidence: Evidence | null;
  /** Tasks that can start after a yes. */
  waiting: readonly SavantTask[];
  /** The file that is open in the diff. */
  open: string | null;
  source: Source;
}) {
  const files = evidence?.files ?? [];
  const known = evidence?.callers ?? null;
  const tests = files.filter((file) => isTestFile(file.path)).length;

  return (
    <Panel title="Blast radius" source={source} data-testid="g03-blast">
      <dl className={styles.list}>
        <div>
          <dt>Files changed</dt>
          <dd>
            {evidence ? `${files.length}, ${tests} of them tests` : 'not known'}
            {evidence ? (
              <ul className={styles.files}>
                {shares(files).map(({ path, share }) => (
                  <li key={path} data-here={path === open || undefined}>
                    <span>{path}</span>
                    <i className={styles.track}>
                      <b style={{ width: `${share * 100}%` }} />
                    </i>
                  </li>
                ))}
              </ul>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Used by</dt>
          {known ? (
            known.map(({ name, uses }) => (
              <dd key={name} data-here={(open !== null && uses.includes(open)) || undefined}>
                {name}
              </dd>
            ))
          ) : (
            <dd>not known, no import map is read</dd>
          )}
        </div>
        <div>
          <dt>Unlocks</dt>
          {waiting.length ? (
            waiting.map((task) => (
              <dd key={task.task_id} title={`${task.title} · ${task.harness}`}>
                {task.title}
              </dd>
            ))
          ) : (
            <dd>Nothing waits on this gate.</dd>
          )}
        </div>
      </dl>
    </Panel>
  );
}
