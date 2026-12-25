import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { pressAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn } from '../../../components/kit/kit';
import { HARNESS_SPECS } from '../../../data/harnesses';
import { PaneLayout, useActions, type PaneProps } from '../parts';
import styles from './Harnesses.module.css';

type Proof = 'label' | 'owner' | 'unchecked';

const PROOF: Record<Proof, { glyph: string; word: string }> = {
  label: { glyph: '◦', word: 'Label only' },
  owner: { glyph: '◇', word: 'Requires owner approval' },
  unchecked: { glyph: '◇', word: 'Unverified' },
};

/** What has to be known before a harness may work, in the order it is asked. */
const FIELDS: readonly { id: string; label: string; value: string | null; proof: Proof }[] = [
  { id: 'model', label: 'Model label', value: null, proof: 'label' },
  { id: 'host', label: 'Host', value: 'Not yet probed', proof: 'unchecked' },
  { id: 'probe', label: 'Last probe', value: 'Not yet probed', proof: 'unchecked' },
  { id: 'account', label: 'Account', value: 'Not linked', proof: 'owner' },
  { id: 'capability', label: 'Capability', value: 'Not granted', proof: 'owner' },
  { id: 'data', label: 'Data class', value: 'Not set', proof: 'owner' },
  { id: 'cost', label: 'Cost ceiling', value: 'Not set', proof: 'owner' },
];
const cellsWith = (proof: Proof) => FIELDS.filter((field) => field.proof === proof).length * HARNESS_SPECS.length;

const ROSTER: Source = { state: 'unknown', asOf: null, reason: 'The list is built in. No probe has run.' };
const EVIDENCE: Source = { ...ROSTER, reason: 'Nothing has been checked' };
const BOARD: Source = { ...ROSTER, reason: 'Nothing is proven yet. Each line stops at its first gate.' };

function Chip({ proof, children }: { proof: Proof; children?: ReactNode }) {
  return (
    <span className={styles.chip} data-proof={proof}>
      <span aria-hidden="true">{PROOF[proof].glyph}</span>
      {children ?? PROOF[proof].word}
    </span>
  );
}

function Line({ label, value, proof }: { label: string; value: ReactNode; proof?: Proof }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {proof ? (
        <dd data-beside={proof !== 'owner' || undefined}>
          <Chip proof={proof} />
        </dd>
      ) : null}
    </div>
  );
}

export function Harnesses({ onOpenConnections, ...pane }: PaneProps & { onOpenConnections: () => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const rows = useRef<Record<string, HTMLButtonElement | null>>({});
  const selected = HARNESS_SPECS.find((harness) => harness.id === selectedId) ?? null;
  const shown = panelOpen ? selected : null;

  const { inspect, connections } = useMemo(() => {
    const inspect: NamedAction = {
      name: 'settings.harness.inspect',
      label: (id) => `Show the evidence for ${HARNESS_SPECS.find((harness) => harness.id === id)?.name ?? 'a harness'}`,
      blocked: (id) => (HARNESS_SPECS.some((harness) => harness.id === id) ? null : 'No harness has that name'),
      run: (id) => {
        setSelectedId(id);
        setPanelOpen(true);
      },
    };
    const connections: NamedAction = {
      name: 'settings.connections.open',
      label: () => 'Open Settings, Connections',
      run: onOpenConnections,
    };
    return { inspect, connections };
  }, [onOpenConnections]);
  useActions(useMemo(() => [inspect, connections], [inspect, connections]));

  useEffect(() => {
    if (!panelOpen || !selectedId) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPanelOpen(false);
      rows.current[selectedId]?.focus();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [panelOpen, selectedId]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = HARNESS_SPECS.length - 1;
    const to: Record<string, number> = {
      ArrowDown: Math.min(index + 1, last),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: last,
    };
    const next = Object.hasOwn(to, event.key) ? HARNESS_SPECS[to[event.key]!] : undefined;
    if (next) {
      event.preventDefault();
      setSelectedId(next.id);
      rows.current[next.id]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pressAction(inspect.name, HARNESS_SPECS[index]!.id);
    }
  };

  const route = (
    <Btn action={connections} variant="quiet" className={styles.route}>
      Settings, Connections
    </Btn>
  );

  return (
    <PaneLayout
      pane={pane}
      controlsSource={ROSTER}
      controls={
        <>
          <p className={styles.count} data-testid="settings-harness-count">
            {HARNESS_SPECS.length} listed · approval status unknown
          </p>
          <ul className={styles.rows} data-testid="settings-harness-rows">
            {HARNESS_SPECS.map((harness, index) => {
              const on = selectedId === harness.id;
              return (
                <li key={harness.id} data-testid={`settings-harness-${harness.id}`} data-harness-sprite={harness.id}>
                  <button
                    type="button"
                    ref={(element) => {
                      rows.current[harness.id] = element;
                    }}
                    tabIndex={on || (!selectedId && index === 0) ? 0 : -1}
                    aria-current={on ? 'true' : undefined}
                    data-action={inspect.name}
                    data-action-arg={harness.id}
                    onClick={() => pressAction(inspect.name, harness.id)}
                    onKeyDown={(event) => onKeyDown(event, index)}
                  >
                    <span className={styles.index} aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className={styles.name}>{harness.name}</span>{' '}
                    <span className={styles.model}>{harness.model || '—'}</span>{' '}
                    <span className="sr-only">Label only, Unverified, Not yet probed</span>
                    <span aria-hidden="true">›</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      }
      detail={
        <aside className={styles.aside} aria-labelledby="settings-harness-panel-title">
          <Panel title={shown ? 'Harness evidence' : 'Roster summary'} source={EVIDENCE} headingLevel={3}>
            <div className={styles.head}>
              <h4 id="settings-harness-panel-title" className={styles.title}>
                {shown ? shown.name : 'Built-in harness roster'}
              </h4>
              {shown ? <Chip proof="unchecked">Unverified · not yet probed</Chip> : null}
            </div>
            {shown ? (
              <>
                <dl className={styles.evidence}>
                  <Line label="Host" value="Not yet probed" proof="unchecked" />
                  <Line label="Model label" value={shown.model || '—'} proof="label" />
                  <Line label="Account" value="Not linked" proof="owner" />
                  <Line label="Capability" value="Not granted" proof="owner" />
                  <Line label="Data class" value="Not set" proof="owner" />
                  <Line label="Cost ceiling" value="Not set" proof="owner" />
                  <Line label="Last probe" value="Not yet probed" proof="unchecked" />
                  <Line label="Reason" value="No probe has run" />
                  <Line label="Route" value={route} />
                </dl>
                <p className={styles.copy}>
                  Built-in roster only, so its approval status is unknown. Each line is approved separately. Nothing can
                  be switched on here.
                </p>
              </>
            ) : (
              <>
                <dl className={styles.evidence}>
                  <Line label="Listed" value={`${HARNESS_SPECS.length} harnesses`} />
                  <Line label="Approved" value="Unknown" proof="owner" />
                  <Line label="Last probe" value="Not yet probed" proof="unchecked" />
                  <Line label="Route" value={route} />
                </dl>
                <p className={styles.copy}>
                  Select a row to inspect it. Approval status is unknown. A model label is not proof of what runs.
                </p>
              </>
            )}
          </Panel>
        </aside>
      }
      hero={
        <Panel hero title="What is proven about each one" source={BOARD}>
          <div className={styles.board} role="img" aria-label={`Of ${FIELDS.length * HARNESS_SPECS.length} facts, ${cellsWith('label')} are labels, ${cellsWith('unchecked')} were never checked and ${cellsWith('owner')} wait for your approval`}>
            <div className={styles.heads}>
              <span />
              {FIELDS.map((field) => (
                <span key={field.id} data-proof={field.proof}>
                  <span>{field.label}</span>
                  <span>{field.value ?? 'a name, not proof'}</span>
                </span>
              ))}
            </div>
            {HARNESS_SPECS.map((harness) => (
              <div
                key={harness.id}
                className={styles.bay}
                data-on={selectedId === harness.id || undefined}
                onClick={() => pressAction(inspect.name, harness.id)}
              >
                <span>{harness.name}</span>
                {FIELDS.map((field) => (
                  <span key={field.id} className={field.proof === 'label' ? styles.label : styles.gate} data-proof={field.proof}>
                    {field.proof === 'label' ? harness.model || '—' : null}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <ul className={styles.key}>
            <li data-proof="label">{cellsWith('label')} labels, not proof</li>
            <li data-proof="unchecked">{cellsWith('unchecked')} never checked</li>
            <li data-proof="owner">{cellsWith('owner')} wait for your approval</li>
          </ul>
        </Panel>
      }
    />
  );
}
