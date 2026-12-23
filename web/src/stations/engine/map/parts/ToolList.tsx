import { useRef, type KeyboardEvent } from 'react';
import { ActionButton } from '../../../../actions/ActionButton';
import { pressAction, type NamedAction } from '../../../../actions/namedActions';
import { HarnessSprite } from '../../../../components/HarnessSprite';
import { selectToolAction } from '../mapActions';
import { currentRun, findRun, MAP_TOOLS, toolState, toolWord, useMap } from '../mapStore';
import styles from '../EngineMapView.module.css';

export function ToolList({ openWorkspace }: { openWorkspace: NamedAction }) {
  const map = useMap();
  const listRef = useRef<HTMLUListElement>(null);
  const selected = findRun(map, map.selectedRunId)?.tool;

  const onKey = (event: KeyboardEvent, index: number) => {
    const last = MAP_TOOLS.length - 1;
    const next = { ArrowDown: index === last ? 0 : index + 1, ArrowUp: index === 0 ? last : index - 1, Home: 0, End: last }[
      event.key
    ];
    if (next === undefined) return;
    event.preventDefault();
    listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')[next]?.focus();
    pressAction(selectToolAction.name, MAP_TOOLS[next]!.id);
  };

  return (
    <aside id="harness-dock" className={`${styles.panel} ${styles.tools}`} data-side="left" aria-label="Tools">
      <ul ref={listRef} id="harness-dock-list" className={styles.toolList} role="listbox" aria-label="Tools">
        {MAP_TOOLS.map((tool, index) => {
          const state = toolState(map, tool.id);
          const run = currentRun(map, tool.id);
          const isSelected = tool.id === selected;
          return (
            <li key={tool.id} role="presentation">
              <ActionButton
                action={selectToolAction}
                arg={tool.id}
                className={styles.toolRow}
                role="option"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                data-harness-id={tool.id}
                onKeyDown={(event) => onKey(event, index)}
              >
                <span className={styles.character}>
                  <HarnessSprite harnessId={tool.id} state={state} size={56} />
                </span>
                <span className={styles.toolText}>
                  <span className={styles.toolName}>
                    {tool.name}
                    <img src={`/assets/harness-logos/${tool.id}.svg`} alt="" width={14} height={14} />
                  </span>
                  <span className={styles.status} data-state={run?.state === 'failed' ? 'failed' : state}>
                    {toolWord(map, tool.id)}
                  </span>
                  <span className={styles.quiet}>{run?.title ?? 'Nothing yet'}</span>
                </span>
              </ActionButton>
            </li>
          );
        })}
      </ul>
      <ActionButton action={openWorkspace} className={styles.workspaceLink} data-testid="earth-open-workspace">
        Workspace
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5" />
        </svg>
      </ActionButton>
    </aside>
  );
}
