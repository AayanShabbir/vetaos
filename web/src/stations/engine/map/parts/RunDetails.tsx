import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { pressAction, type NamedAction } from '../../../../actions/namedActions';
import { Btn, KeyValue, Meter, Panel, Row, RowList, SectionTitle, StateChip } from '../../../../components/kit/kit';
import { actionProps, askStopAction, keepAction, openRunAction, selectRunAction, stopRunAction } from '../mapActions';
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
import { Mark } from './Mark';
import { RUN_TONE } from './ToolList';
import styles from '../EngineMapView.module.css';

function RunLink({ run }: { run: MapRun }) {
  const map = useMap();
  return (
    <li>
      <Row
        {...actionProps(selectRunAction, run.id)}
        title={
          <span className={styles.named}>
            <Mark id={run.tool} state={toolState(map, run.tool)} />
            <span>{run.title}</span>
          </span>
        }
        trailing={<StateChip tone={RUN_TONE[run.state]}>{RUN_WORD[run.state]}</StateChip>}
      />
    </li>
  );
}

function RunPanel({ run, now, close, extra }: { run: MapRun; now: number; close?: NamedAction; extra?: boolean }) {
  const map = useMap();
  const tool = toolOf(run.tool);
  const parent = run.parent ? findRun(map, run.parent) : undefined;
  const children = map.runs.filter((item) => item.parent === run.id);
  const alsoStops = branchOf(map, run.id).filter(isOpen).length - 1;
  const clock = (at: number) =>
    new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tool.timeZone });
  const cannotOpen = openRunAction.blocked?.(run.id);

  // The confirm buttons remove themselves when pressed; keep the keyboard in this panel.
  const confirming = map.confirmStop === run.id && !extra;
  const panel = useRef<HTMLElement>(null);
  const wasConfirming = useRef(false);
  useLayoutEffect(() => {
    if (wasConfirming.current && !confirming && document.activeElement === document.body) {
      panel.current?.querySelector<HTMLElement>(isOpen(run) ? `[data-action="${askStopAction.name}"]` : 'h3')?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming, run]);

  const onConfirmKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    // Otherwise the shell takes Escape as "leave Engine".
    event.preventDefault();
    event.stopPropagation();
    pressAction(keepAction.name);
  };

  return (
    <Panel
      ref={panel}
      id={extra ? undefined : 'harness-inspector'}
      className={extra ? styles.second : undefined}
      aria-label={extra ? 'Related run' : 'Selected run'}
      title={
        <span className={styles.named}>
          <Mark id={tool.id} state={toolState(map, run.tool)} size={20} />
          <span id={extra ? undefined : 'inspector-name'}>{tool.name}</span>
        </span>
      }
      meta={`${tool.city} · ${clock(now)} there`}
      actions={
        close ? (
          <Btn variant="quiet" action={close} className={styles.close}>
            Close
          </Btn>
        ) : undefined
      }
    >
      <StateChip tone={RUN_TONE[run.state]}>
        {`${RUN_WORD[run.state]} · ${sinceLabel(run.startedAt, run.endedAt ?? now)}`}
      </StateChip>
      <h3 className={styles.runTitle} tabIndex={-1}>
        {run.title}
      </h3>
      <p className={styles.note}>{run.note}</p>
      <KeyValue
        rows={[
          ['Started', clock(run.startedAt)],
          ...(run.endedAt ? [['Ended', clock(run.endedAt)] as const] : []),
          ...(run.step && isOpen(run) ? [['Step', `${run.step[0]} of ${run.step[1]}`] as const] : []),
        ]}
      />
      {run.step && isOpen(run) ? (
        <Meter label={`Step ${run.step[0]} of ${run.step[1]}`} value={(100 * run.step[0]) / run.step[1]} />
      ) : null}

      {confirming ? (
        <footer className={styles.buttons} role="group" aria-label="Confirm stop" onKeyDown={onConfirmKey}>
          <p>{alsoStops ? `Stop this and ${alsoStops} it handed over?` : 'Stop this run?'}</p>
          <Btn action={keepAction} arg={run.id} autoFocus>
            Keep going
          </Btn>
          <Btn action={stopRunAction} arg={run.id} variant="danger">
            {alsoStops ? `Stop all ${alsoStops + 1}` : 'Stop it'}
          </Btn>
        </footer>
      ) : (
        <footer className={styles.buttons}>
          <Btn action={openRunAction} arg={run.id} variant="chosen">
            {run.state === 'needs' ? 'Review' : 'Open'}
          </Btn>
          {!extra ? (
            <Btn action={askStopAction} arg={run.id}>
              Stop
            </Btn>
          ) : null}
          {cannotOpen ? <p>{cannotOpen}</p> : null}
        </footer>
      )}

      {parent ? (
        <>
          <SectionTitle>Given by</SectionTitle>
          <RowList>
            <RunLink run={parent} />
          </RowList>
        </>
      ) : null}
      {children.length ? (
        <>
          <SectionTitle>Handed over</SectionTitle>
          <RowList>
            {children.map((child) => (
              <RunLink key={child.id} run={child} />
            ))}
          </RowList>
        </>
      ) : null}
    </Panel>
  );
}

export function RunDetails({ now, open, close }: { now: number; open: boolean; close: NamedAction }) {
  const map = useMap();
  const run = findRun(map, map.selectedRunId);
  if (!run) return null;
  const related = relatedRun(map, run);
  return (
    <div className={styles.details} data-open={open || undefined}>
      <RunPanel run={run} now={now} close={close} />
      {/* Only the wide Rig screen is tall and wide enough to keep this one open too. */}
      {related ? <RunPanel run={related} now={now} extra /> : null}
    </div>
  );
}
