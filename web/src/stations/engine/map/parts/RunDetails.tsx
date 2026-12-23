import { ActionButton } from '../../../../actions/ActionButton';
import type { NamedAction } from '../../../../actions/namedActions';
import { HarnessSprite } from '../../../../components/HarnessSprite';
import { askStopAction, keepAction, selectRunAction, stopRunAction } from '../mapActions';
import {
  branchOf,
  findRun,
  isOpen,
  relatedRun,
  RUN_WORD,
  sinceLabel,
  toolOf,
  toolState,
  useMap,
  type MapRun,
} from '../mapStore';
import styles from '../EngineMapView.module.css';

function RunLink({ run }: { run: MapRun }) {
  const map = useMap();
  return (
    <ActionButton action={selectRunAction} arg={run.id} className={styles.runLink}>
      <span className={styles.miniCharacter}>
        <HarnessSprite harnessId={run.tool} state={toolState(map, run.tool)} size={28} />
      </span>
      <span className={styles.runLinkText}>{run.title}</span>
      <span className={styles.status} data-state={run.state}>
        {RUN_WORD[run.state]}
      </span>
    </ActionButton>
  );
}

function RunPanel({ run, now, openRun, extra }: { run: MapRun; now: number; openRun: NamedAction; extra?: boolean }) {
  const map = useMap();
  const tool = toolOf(run.tool);
  const state = toolState(map, run.tool);
  const parent = run.parent ? findRun(map, run.parent) : undefined;
  const children = map.runs.filter((item) => item.parent === run.id);
  const alsoStops = branchOf(map, run.id).filter(isOpen).length - 1;
  const time = new Date(now).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tool.timeZone });

  return (
    <aside
      id={extra ? undefined : 'harness-inspector'}
      className={`${styles.panel} ${styles.details} ${extra ? styles.second : ''}`}
      data-side="right"
      aria-label={extra ? 'Related run' : 'Selected run'}
    >
      <div className={styles.detailsBody}>
        <header className={styles.identity}>
          <span className={styles.bigCharacter}>
            <HarnessSprite harnessId={tool.id} state={state} size={80} />
          </span>
          <div>
            <h2 id={extra ? undefined : 'inspector-name'}>
              {tool.name}
              <img src={`/assets/harness-logos/${tool.id}.svg`} alt="" width={16} height={16} />
            </h2>
            <p className={styles.quiet}>{`${tool.city} · ${time}`}</p>
          </div>
        </header>

        <section className={styles.now} data-state={run.state}>
          <span className={styles.status} data-state={run.state}>
            {`${RUN_WORD[run.state]} · ${sinceLabel(run.startedAt, run.endedAt ?? now)}`}
          </span>
          <h3>{run.title}</h3>
          <p>{run.note}</p>
          {run.step && isOpen(run) ? (
            <div className={styles.steps} role="img" aria-label={`Step ${run.step[0]} of ${run.step[1]}`}>
              {Array.from({ length: run.step[1] }, (_, i) => (
                <i key={i} data-on={i < run.step![0] || undefined} />
              ))}
            </div>
          ) : null}
        </section>

        {parent ? (
          <section className={styles.related}>
            <h4>Given by</h4>
            <RunLink run={parent} />
          </section>
        ) : null}
        {children.length ? (
          <section className={styles.related}>
            <h4>Handed over</h4>
            {children.map((child) => (
              <RunLink key={child.id} run={child} />
            ))}
          </section>
        ) : null}

        {map.confirmStop === run.id && !extra ? (
          <footer className={styles.confirm} role="group" aria-label="Confirm stop">
            <p>{alsoStops ? `Stop this and ${alsoStops} it handed over?` : 'Stop this run?'}</p>
            <ActionButton action={keepAction} arg={run.id} className={styles.button} autoFocus>
              Keep going
            </ActionButton>
            <ActionButton action={stopRunAction} arg={run.id} className={styles.button} data-kind="stop">
              {alsoStops ? `Stop all ${alsoStops + 1}` : 'Stop it'}
            </ActionButton>
          </footer>
        ) : (
          <footer className={styles.buttons}>
            <ActionButton action={openRun} arg={run.id} className={styles.button} data-kind="main">
              {run.state === 'needs' ? 'Review' : 'Open'}
            </ActionButton>
            {!extra ? (
              <ActionButton action={askStopAction} arg={run.id} className={styles.button}>
                Stop
              </ActionButton>
            ) : null}
          </footer>
        )}
      </div>
    </aside>
  );
}

export function RunDetails({ now, openRun }: { now: number; openRun: NamedAction }) {
  const map = useMap();
  const run = findRun(map, map.selectedRunId);
  if (!run) return null;
  const related = relatedRun(map, run);
  return (
    <>
      <RunPanel run={run} now={now} openRun={openRun} />
      {/* Only the wide Rig screen has room for this one. */}
      {related ? <RunPanel run={related} now={now} openRun={openRun} extra /> : null}
    </>
  );
}
