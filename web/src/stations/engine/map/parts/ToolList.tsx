import { useRef, type KeyboardEvent } from 'react';
import { pressAction, type NamedAction } from '../../../../actions/namedActions';
import { Btn, Empty, Meta, Panel, Row, RowList, SectionTitle, StateChip, type Tone } from '../../../../components/kit/kit';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { actionProps, selectRunAction, selectToolAction } from '../mapActions';
import {
  currentRun,
  findRun,
  MAP_TOOLS,
  RUN_WORD,
  sinceLabel,
  toolOf,
  toolState,
  toolWord,
  useMap,
  type MapRun,
  type RunState,
  type ToolId,
} from '../mapStore';
import { Mark } from './Mark';
import styles from '../EngineMapView.module.css';

export const RUN_TONE: Record<RunState, Tone> = {
  working: 'ok',
  needs: 'wait',
  done: 'idle',
  failed: 'fail',
  stopped: 'idle',
};

const onMap = (id: string): id is ToolId => MAP_TOOLS.some((tool) => tool.id === id);
/** All nine, the ones with runs first. */
const HARNESSES = [...HARNESS_SPECS].sort((a, b) => Number(onMap(b.id)) - Number(onMap(a.id)));

export function ToolList({ openWorkspace, now }: { openWorkspace: NamedAction; now: number }) {
  const map = useMap();
  const listRef = useRef<HTMLUListElement>(null);
  const selected = findRun(map, map.selectedRunId)?.tool;
  const needs = map.runs.filter((run) => run.state === 'needs');
  const others = map.runs.filter((run) => run.state !== 'needs').sort((a, b) => b.startedAt - a.startedAt);

  const onKey = (event: KeyboardEvent, index: number) => {
    const last = HARNESSES.length - 1;
    const next = { ArrowDown: index === last ? 0 : index + 1, ArrowUp: index === 0 ? last : index - 1, Home: 0, End: last }[
      event.key
    ];
    if (next === undefined) return;
    event.preventDefault();
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[next]?.focus();
    pressAction(selectToolAction.name, HARNESSES[next]!.id);
  };

  const runRow = (run: MapRun, waiting?: boolean) => (
    <li key={run.id}>
      <Row
        {...actionProps(selectRunAction, run.id)}
        aria-pressed={run.id === map.selectedRunId}
        selected={run.id === map.selectedRunId}
        title={
          <span className={styles.named}>
            <Mark id={run.tool} state={toolState(map, run.tool)} />
            <span>{run.title}</span>
          </span>
        }
        trailing={
          waiting ? (
            <Meta>{sinceLabel(run.startedAt, now)}</Meta>
          ) : (
            <StateChip tone={RUN_TONE[run.state]}>{RUN_WORD[run.state]}</StateChip>
          )
        }
        meta={waiting ? `${toolOf(run.tool).name} · ${run.note}` : undefined}
      />
    </li>
  );

  return (
    <Panel
      id="harness-dock"
      className={styles.list}
      aria-label="Tools"
      title={`Harnesses · ${HARNESSES.length}`}
      actions={
        <Btn action={openWorkspace} data-testid="earth-open-workspace">
          Workspace
        </Btn>
      }
    >
      <RowList ref={listRef} id="harness-dock-list" role="listbox" aria-label="Tools">
        {HARNESSES.map((harness, index) => {
          const mapped = onMap(harness.id) ? harness.id : null;
          const state = mapped ? toolState(map, mapped) : 'idle';
          const run = mapped ? currentRun(map, mapped) : undefined;
          const isSelected = harness.id === selected;
          return (
            <li key={harness.id} role="presentation">
              <Row
                {...actionProps(selectToolAction, harness.id)}
                role="option"
                aria-selected={isSelected}
                selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-harness-id={harness.id}
                onKeyDown={(event) => onKey(event, index)}
                title={
                  <span className={styles.named}>
                    <Mark id={harness.id} state={state} />
                    <span>{harness.name}</span>
                  </span>
                }
                trailing={
                  mapped ? (
                    <StateChip tone={run ? RUN_TONE[run.state] : 'idle'}>{toolWord(map, mapped)}</StateChip>
                  ) : (
                    <span title={selectToolAction.blocked?.(harness.id) ?? undefined}>
                      <Meta>No runs</Meta>
                    </span>
                  )
                }
              />
            </li>
          );
        })}
      </RowList>

      <SectionTitle>Needs you</SectionTitle>
      {needs.length ? (
        <RowList aria-label="Needs you">{needs.map((run) => runRow(run, true))}</RowList>
      ) : (
        <Empty title="Nothing needs you">
          <p>No run is waiting for your answer.</p>
        </Empty>
      )}

      <SectionTitle>Recent runs</SectionTitle>
      <RowList aria-label="Recent runs">{others.map((run) => runRow(run))}</RowList>
    </Panel>
  );
}
