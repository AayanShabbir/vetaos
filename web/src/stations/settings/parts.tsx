import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Panel, type Source } from '../../components/deck';
import { Btn, Meta } from '../../components/kit/kit';
import { SourceLabel } from '../../components/StationReadout';
import { useAssemble } from '../../motion';
import type { SettingsPaneId } from '../../settingsMetadata';
import { Register } from './Register';
import styles from './SettingsStation.module.css';

/** Keeps the named actions of a pane on the screen while the pane is there. */
export function useActions(actions: readonly NamedAction[]): void {
  useEffect(() => registerActions(actions), [actions]);
}

/** The inner size of an element in whole pixels, so that a graphic can draw one unit as one pixel. */
export function useBox(width = 800, height = 640) {
  const [box, setBox] = useState({ width, height });
  const ref = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      const read = () =>
        setBox({ width: Math.floor(element.clientWidth) || width, height: Math.floor(element.clientHeight) || height });
      read();
      if (typeof ResizeObserver !== 'function') return;
      const observer = new ResizeObserver(read);
      observer.observe(element);
      return () => observer.disconnect();
    },
    [width, height],
  );
  return [ref, box] as const;
}

export interface PaneProps {
  page: SettingsPaneId;
  title: string;
  /** The line that names the source of the controls. */
  source: string;
  stateLabel: string;
  age?: string | null;
}

/** What this browser knows by itself, read when the pane opened. */
export function useLocalSource(): Source {
  const [asOf] = useState(() => new Date().toISOString());
  return useMemo(() => ({ state: 'live', asOf }), [asOf]);
}

/** Controls and details at the left, the one hero at the right. The list of all settings takes the room that is left. */
export function PaneLayout({
  pane,
  controls,
  controlsSource,
  detail,
  hero,
}: {
  pane: PaneProps;
  controls: ReactNode;
  controlsSource?: Source;
  detail?: ReactNode;
  hero: ReactNode;
}) {
  const open = useAssemble('settings');
  const local = useLocalSource();
  const place = (index: number, area: string) => {
    const move = open(index);
    return { ...move, className: [styles.cell, area, move.className].filter(Boolean).join(' ') };
  };
  return (
    <div className={styles.pane} data-page={pane.page}>
      <div {...place(0, styles.controls!)}>
        <Panel title={pane.title} source={controlsSource ?? local}>
          <SourceLabel
            source={pane.source}
            stateLabel={pane.stateLabel}
            region={pane.page}
            testId={`settings-${pane.page}-source`}
            age={pane.age ?? null}
          />
          {controls}
        </Panel>
      </div>
      {detail ? <div {...place(1, styles.detail!)}>{detail}</div> : null}
      <div {...place(2, styles.heroCell!)}>{hero}</div>
      {/* It shows values, and Privacy promises to show none. */}
      {pane.page === 'privacy' ? null : (
        <div {...place(3, styles.register!)}>
          <Register />
        </div>
      )}
    </div>
  );
}

export function Field({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
      {note ? <Meta>{note}</Meta> : null}
    </div>
  );
}

export function Switch({
  label,
  on,
  action,
  testId,
}: {
  label: string;
  on: boolean;
  action: NamedAction;
  testId: string;
}) {
  return (
    <Btn role="switch" className={styles.switch} data-testid={testId} aria-checked={on} action={action}>
      <span className={styles.switchMark} aria-hidden="true" />
      <span>
        {label}: {on ? 'On' : 'Off'}
      </span>
    </Btn>
  );
}

/** Facts of this build: name at the left, what it is at the right. */
export function Facts({
  testId,
  rowTestId,
  rows,
}: {
  testId: string;
  rowTestId?: string;
  rows: readonly { id: string; label: string; value: ReactNode }[];
}) {
  return (
    <dl className={styles.facts} data-testid={testId}>
      {rows.map((row) => (
        <div key={row.id} data-testid={rowTestId ? `${rowTestId}-${row.id}` : undefined}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
