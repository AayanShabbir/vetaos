import { useEffect, useMemo, type KeyboardEvent, type ReactNode } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import chamferStyles from '../../components/chamfer.module.css';
import { Truth } from '../../components/deck';
import { Btn } from '../../components/kit/kit';
import { Segmented } from '../../components/Segmented';
import { useStation } from '../../shell';
import { engineNeeds } from './lifeHomeModel';
import { selectLife, useLifeSelection } from './lifeSelection';
import styles from './LifeStation.module.css';

const LIFE_TABS = [
  ['today', 'Today'],
  ['week', 'Week'],
  ['goals', 'Goals'],
] as const;

/** Life's own buttons by name, so Veta can press what a person can press. They live as long as the screen. */
export function useLifeActions() {
  const { openAthena, openCommandPalette, selectStation, selectSubTab } = useStation();
  const actions = useMemo(() => {
    const openEngine: NamedAction = {
      name: 'life.openEngine',
      label: () => 'Open the Engine map',
      run: () =>
        selectStation('engine', {
          subTab: 'orbital',
          returnFocusSelector: '[data-testid="life-open-earth"]',
        }),
    };
    const openSchool: NamedAction = {
      name: 'life.openSchool',
      label: () => 'Open the School board',
      run: () =>
        selectStation('school', { returnFocusSelector: '[data-testid="life-open-school-board"]' }),
    };
    const askVeta: NamedAction = {
      name: 'life.askVeta',
      label: () => 'Open Veta',
      run: openAthena,
    };
    const command: NamedAction = {
      name: 'life.command',
      label: () => 'Open the command list',
      run: openCommandPalette,
    };
    const openTab: NamedAction = {
      name: 'life.openTab',
      label: (id) => `Show ${LIFE_TABS.find(([tab]) => tab === id)?.[1] ?? 'this tab'}`,
      blocked: (id) => (LIFE_TABS.some(([tab]) => tab === id) ? null : 'There is no such tab'),
      run: (id) => {
        selectSubTab('life', id);
        selectLife(`life-tab-${id}`);
      },
    };
    const back: NamedAction = {
      name: 'life.back',
      label: (id) => `Back to ${LIFE_TABS.find(([tab]) => tab === id)?.[1] ?? 'the tab'}`,
      blocked: (id) => (LIFE_TABS.some(([tab]) => tab === id) ? null : 'There is no such tab'),
      run: (id) => selectLife(`life-tab-${id}`),
    };
    return { openEngine, openSchool, askVeta, command, openTab, back };
  }, [openAthena, openCommandPalette, selectStation, selectSubTab]);
  useEffect(() => registerActions(Object.values(actions)), [actions]);
  return actions;
}

export type LifeActions = ReturnType<typeof useLifeActions>;

export function LifeListHeader({
  actions,
  children,
}: {
  actions: LifeActions;
  children?: ReactNode;
}) {
  const { activeSubTabs } = useStation();
  const pane = activeSubTabs.life ?? 'today';
  const { needs, source } = engineNeeds();
  const options = LIFE_TABS.map(([id, label]) => ({
    value: id,
    label,
    testId: `life-tab-${id}`,
    attrs: { 'data-life-id': `life-tab-${id}`, 'data-life-label': label },
    content: (
      <span data-testid={`menubar-word-${id}`} aria-pressed={pane === id ? 'true' : 'false'}>
        {label}
      </span>
    ),
  }));

  return (
    <header className={styles.bar}>
      <Segmented
        variant="hud"
        className={`${chamferStyles.chamfer} ${styles.tabs}`}
        ariaLabel="Life sections"
        testId="life-tabs"
        options={options}
        value={pane}
        onChange={(id) => actions.openTab.run(id)}
      />
      <div className={styles.needs}>
        <Btn
          action={actions.openEngine}
          id="life-open-earth"
          data-testid="life-open-earth"
          data-needs={needs}
          className={`${styles.needsLine} ${styles.lifeAgent}`}
        >
          <span aria-hidden="true" className={needs ? styles.waitMark : styles.calmMark}>
            {needs ? '◆' : '●'}
          </span>
          <span>
            {needs === 0
              ? 'No agent needs you'
              : `${needs} ${needs === 1 ? 'agent needs' : 'agents need'} you`}
          </span>
          <span className={styles.low}>Open Engine</span>
          <span aria-hidden="true">→</span>
        </Btn>
        <Truth source={source} />
      </div>
      {children}
    </header>
  );
}

export function LifeOption({
  id,
  label,
  className,
  children,
  pressed,
  urgency,
  onToggle,
}: {
  id: string;
  label: string;
  className?: string;
  children: ReactNode;
  pressed?: boolean;
  urgency?: string;
  onToggle?: () => void;
}) {
  const { selectedId } = useLifeSelection();
  const selected = selectedId === id;
  return (
    <button
      type="button"
      role="option"
      className={`${styles.option} ${className ?? ''}`}
      data-testid={`life-item-${id}`}
      data-life-id={id}
      data-life-label={label}
      data-urgency={urgency}
      aria-selected={selected}
      aria-pressed={pressed}
      onClick={() => {
        onToggle?.();
        selectLife(id);
      }}
    >
      {children}
    </button>
  );
}

const STEP: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (index, count) => (Math.max(index, 0) + 1) % count,
  ArrowUp: (index, count) => (Math.max(index, 0) - 1 + count) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/** Arrow, Home and End go through every row of the pane and choose it. */
export function onLifeListKey(event: KeyboardEvent<HTMLElement>): void {
  // The tabs and the text field have their own use for these keys.
  if ((event.target as HTMLElement).closest('[role="tablist"], input, textarea')) return;
  const step = STEP[event.key];
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
  if (!step || rows.length === 0) return;
  event.preventDefault();
  const row =
    rows[
      step(
        rows.findIndex((item) => item.contains(document.activeElement)),
        rows.length,
      )
    ];
  row?.focus();
  const id = row?.dataset.lifeId;
  if (id) selectLife(id);
}
